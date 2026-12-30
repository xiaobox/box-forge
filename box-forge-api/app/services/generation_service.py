"""Generation 服务：create / get / list。

不做的事：
- 不入队 arq job——路由层在 create_generation 后调 redis.enqueue_job
- 不调 Provider——那是 worker job 的事
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy import exists, func, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.core.input_assets import NIL_ASSET_ID, has_tail_frame_input, positive_float
from app.core.upload_limits import MAX_AVATAR_AUDIO_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_BYTES
from app.deps import can_manage_primary_team
from app.infra.object_storage import ObjectStorage
from app.models import Asset, Generation, Project, User
from app.providers.base import GenerationKind, GenerationRequest, InputAsset
from app.providers.registry import ProviderRegistry
from app.providers.ucloud import derive_capability, get_by_logical_id
from app.providers.ucloud._common import (
    parse_seed_value,
    validate_image_size,
    validate_prompt_contract,
    validate_reference_media,
)
from app.providers.ucloud.doubao import (
    SEEDANCE_REFERENCE_VIDEO_MODELS,
    check_seedance_reference_video_pixels,
)
from app.providers.ucloud.gpt_image import (
    GPT_IMAGE_2_DEATH_COMBO_MESSAGE,
    is_gpt_image_2_death_combo,
    normalize_gpt_image_background,
)
from app.providers.ucloud.hailuo import (
    H3_IMAGE_MODEL_IDS,
    check_h3_reference_audio_duration,
    validate_h3_image_storage_key_extension,
)
from app.providers.ucloud.kling import (
    KLING_O3_MULTI_PROMPT_MAX_LENGTH,
    KLING_O3_MULTI_SHOT_PLACEHOLDER,
    KLING_O3_REFERENCE_VIDEO_TAIL_FRAME_ERROR,
    check_kling_o3_reference_video_dimensions,
    check_kling_o3_reference_video_duration,
    check_kling_o3_reference_video_fps,
    is_kling_o3_feature_reference_video,
)
from app.providers.ucloud.qwen_image import (
    QWEN_IMAGE_3_IDS,
    normalize_qwen_image_3_size,
    validate_qwen_image_3_request,
)
from app.providers.ucloud.text_models import TEXT_VIDEO_SECONDS
from app.providers.ucloud.vidu import (
    vidu_start_end_dimensions_compatible,
    vidu_start_end_mismatch_message,
)
from app.schemas.generation import GenerationOut, ProjectFacetOut
from app.services.asset_service import ALLOWED_AVATAR_AUDIO_MIMES, AssetService
from app.services.audit_service import write_audit
from app.services.project_service import resolve_active_or_default
from app.services.reference_image_metadata import (
    preflight_image_metadata,
    validate_qwen_image_metadata,
)
from app.services.reference_video_metadata import preflight_video_metadata
from app.services.team_model_policy_service import TeamModelPolicyService, is_model_available
from app.services.tts_validation import validate_tts_params
from app.settings import Settings

# admin 旁路：消费侧拥有全部模型权限，与团队策略无关（地基 ADR-4 / spec §5.6）
_POLICY_BYPASS_ROLES: frozenset[str] = frozenset({"system_admin", "team_admin"})
# 当前模型未对你的团队开放（产品文案，禁工程术语 —— 兼容性约束）
MODEL_NOT_AVAILABLE_FOR_TEAM = "当前模型未对你的团队开放，如需使用请联系管理员"
TEXT_VIDEO_UNSUPPORTED_MESSAGE = "这个模型不能看视频，请换一个能看视频的模型"
TEXT_VIDEO_INCOMPLETE_MESSAGE = "视频输入不完整，请重新选择视频"
TEXT_VIDEO_MISSING_MESSAGE = "视频已删除或不可用，请重新选择"

VIDEO_KINDS: frozenset[GenerationKind] = frozenset({"text_to_video", "image_to_video"})
DIGITAL_HUMAN_PROMPT_MAX = 2500
# 非 UCloud/mock model 的服务端 prompt 长度兜底。GenerationCreate.prompt 的
# 32_000 只是运输安全上限；真实 UCloud 模型由显式 PromptPolicy 裁决。
# digital_human 仍走自己更严的 2_500 上限。
NON_TTS_PROMPT_MAX_LENGTH = 4000
DIGITAL_HUMAN_AUDIO_MIN_SECONDS = 2.0
DIGITAL_HUMAN_AUDIO_MAX_SECONDS = 300.0

IN_FLIGHT_STATUSES: tuple[str, ...] = ("queued", "running")
# 生成入队失败时写到生成行上的码与说明：生成页与画布执行器共用这一份
JOB_ENQUEUE_FAILED_CODE = "job_enqueue_failed"
JOB_ENQUEUE_FAILED_MESSAGE = "failed to enqueue generation job"


class InFlightLimitExceeded(Exception):  # noqa: N818
    """用户在途任务数已达并发上限（spec 2026-08-27-generation-feed §4）。路由映射 409。"""

    def __init__(self, limit: int) -> None:
        super().__init__(f"in-flight generations limit reached: {limit}")
        self.limit = limit


@dataclass(frozen=True)
class PreparedGeneration:
    """create_generation 的全部校验与规范化结果：画布运行前检查只校验不入库，创建时再建行。"""

    prompt: str
    params: dict[str, object]
    project_id: uuid.UUID


class GenerationService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        registry: ProviderRegistry,
        storage: ObjectStorage | None = None,
        probe_reference_video: bool = False,
        probe_reference_image: bool = False,
    ) -> None:
        self._session = session
        self._settings = settings
        self._registry = registry
        self._storage = storage
        # Ordinary generation API opts in. Canvas transactions retain worker fallback.
        self._probe_reference_video = probe_reference_video
        self._probe_reference_image = probe_reference_image

    async def count_in_flight(self, owner_id: uuid.UUID) -> int:
        """该用户全 kind 的在途（queued / running）任务数——与顶栏火焰同口径。"""
        return (
            await self._session.execute(
                select(func.count())
                .select_from(Generation)
                .where(
                    Generation.user_id == owner_id,
                    Generation.status.in_(IN_FLIGHT_STATUSES),
                )
            )
        ).scalar_one()

    async def prepare_generation(
        self,
        *,
        owner_id: uuid.UUID,
        kind: GenerationKind,
        model_id: str,
        prompt: str,
        params: dict[str, object],
        input_asset_ids: list[uuid.UUID] | None = None,
        project_id: uuid.UUID | None = None,
        creator_secondary_team_id: uuid.UUID | None = None,
        actor_role: str | None = None,
        enforce_in_flight: bool = True,
    ) -> PreparedGeneration:
        """创建前的全部校验与规范化（顺序、异常与原 create_generation 完全一致）。

        不建生成行、不提交；项目缺失或已停用时可能在当前事务里懒建默认项目（幂等，
        只 flush），由调用方决定提交或回滚。
        enforce_in_flight=False 只跳过在途上限（画布运行前检查用：名额满时排队而不是拒绝）。"""
        model_kind = self._registry.model_kind(model_id)  # 抛 KeyError if missing
        if model_kind != kind:
            raise ValueError(f"model_id {model_id} is {model_kind}, cannot be used for {kind}")
        # 不修改 caller 的 dict；seed 统一以十进制字符串入库，避免 GenerationOut →
        # 浏览器 → 再次生成时经过 JavaScript Number 丢失 int64 精度。
        params = normalize_gpt_image_background(model_id, params)
        if "seed" in params:
            entry = get_by_logical_id(model_id)
            if entry is None:
                raise ValueError("当前模型不支持随机种子 seed，请清空后重试")
            params["seed"] = str(parse_seed_value(params["seed"], entry))
        # 二次拦截：防 CLI / 直接 API 绕过前端导航（spec §5.6）。仅在路由显式传入 actor_role
        # 时生效——内部调用方不传即 opt out。
        if actor_role is not None:
            await self._enforce_model_policy(
                model_id=model_id,
                kind=kind,
                actor_role=actor_role,
                secondary_team_id=creator_secondary_team_id,
            )
        self._registry.resolve(model_id).validate_options(params, has_inputs=bool(input_asset_ids))
        entry = get_by_logical_id(model_id)
        if entry is not None:
            validate_image_size(params, entry)
            validate_reference_media(params, entry, input_asset_ids or [])
        # 并发软上限：放在素材校验之前，满负荷时不做任何昂贵查询。不加锁——两个 tab
        # 同时提交可能都通过计数、偶发多 1 个在途，软上限接受（spec §2「竞态」）。
        if enforce_in_flight:
            limit = self._settings.max_in_flight_generations_per_user
            if await self.count_in_flight(owner_id) >= limit:
                raise InFlightLimitExceeded(limit)
        prompt_text = _normalized_top_level_prompt(
            model_id=model_id,
            prompt=prompt,
            params=params,
        )
        if model_id in QWEN_IMAGE_3_IDS and entry is not None:
            checked_params = dict(params)
            if "seed" in checked_params:
                checked_params["seed"] = parse_seed_value(checked_params["seed"], entry)
            validate_qwen_image_3_request(
                GenerationRequest(
                    generation_id="",
                    kind=kind,
                    model_id=model_id,
                    prompt=prompt_text,
                    params=checked_params,
                    input_assets=[
                        InputAsset(str(a), str(a) if a != NIL_ASSET_ID else "", "")
                        for a in input_asset_ids or []
                    ],
                ),
                entry,
            )
            if "size" in params:
                params["size"] = normalize_qwen_image_3_size(str(params["size"]))
            await self._validate_qwen_image_references(list(input_asset_ids or []))
        else:
            _normalize_negative_prompt(params)
        _validate_generation_prompt_contract(
            kind=kind,
            model_id=model_id,
            prompt=prompt_text,
            params=params,
        )
        _validate_multi_prompt_lengths(model_id=model_id, params=params)
        n_raw = params.get("n", 1)
        n = int(n_raw) if isinstance(n_raw, int | str) else int(str(n_raw))
        if kind == "text_to_image":
            if not prompt_text and not (
                entry is not None and entry.allows_image_only and input_asset_ids
            ):
                raise ValueError("text_to_image requires prompt")
            max_images = entry.max_output_images if entry is not None else 4
            if not (1 <= n <= max_images):
                raise ValueError(f"n must be 1..{max_images} for text_to_image, got {n}")
        elif kind in VIDEO_KINDS:
            if not prompt_text:
                raise ValueError(f"{kind} requires prompt")
            if n != 1:
                raise ValueError(f"n must be 1 for video kinds, got {n}")
            if (
                kind == "image_to_video"
                and not input_asset_ids
                and not _all_image_slots_optional(model_id)
            ):
                raise ValueError("image_to_video requires at least one input_asset_id")
            await self._validate_reference_video(
                owner_id=owner_id,
                model_id=model_id,
                params=params,
                input_asset_ids=list(input_asset_ids or []),
            )
            await self._validate_h3_reference_audio_duration(
                model_id=model_id,
                params=params,
            )
            await self._validate_vidu_start_end_dimensions(
                model_id=model_id,
                input_asset_ids=list(input_asset_ids or []),
            )
        elif kind == "digital_human":
            if n != 1:
                raise ValueError(f"n must be 1 for digital_human, got {n}")
            if len(prompt_text) > DIGITAL_HUMAN_PROMPT_MAX:
                raise ValueError(
                    f"digital_human prompt must be <= {DIGITAL_HUMAN_PROMPT_MAX} chars"
                )
            if not input_asset_ids:
                raise ValueError("digital_human requires a reference image asset")
            audio_source = params.get("audio_source")
            if audio_source == "tts":
                normalized_tts = validate_tts_params(
                    str(params.get("tts_text") or ""),
                    str(params.get("voice_id") or ""),
                    str(params.get("voice_language") or "zh"),
                    params.get("voice_speed", 1.0),
                )
                params["tts_text"] = normalized_tts.text
                params["voice_id"] = normalized_tts.voice_id
                params["voice_language"] = normalized_tts.voice_language
                params["voice_speed"] = normalized_tts.voice_speed
                token = params.get("tts_audio_token")
                if token is not None:
                    if not str(token).startswith(f"tts-previews/{owner_id}/"):
                        raise ValueError("试听语音已过期，请重新试听后再生成")
            elif audio_source == "upload":
                if len(input_asset_ids) < 2:
                    raise ValueError(
                        "digital_human upload mode requires an audio asset "
                        "(input_asset_ids: [image, audio])"
                    )
                await self._validate_digital_human_audio_asset(
                    owner_id=owner_id,
                    asset_id=input_asset_ids[1],
                )
            else:
                raise ValueError("digital_human requires audio_source = 'upload' | 'tts'")
        elif kind == "text_to_speech":
            if n != 1:
                raise ValueError(f"n must be 1 for text_to_speech, got {n}")
            entry = get_by_logical_id(model_id)
            if entry is None or entry.tts_config is None:
                raise ValueError(f"unknown text_to_speech model: {model_id}")
            cfg = entry.tts_config
            if not prompt_text:
                raise ValueError("请输入要合成的文字")
            voice_mode = str(params.get("voice_mode") or "preset")
            emo_control_method = _coerce_tts_emo_control_method(params.get("emo_control_method"))
            # speech JSON 端点结构上带不了音频文件——情感参考音频只有克隆模式的
            # multipart 端点能附 emo_audio_file（设计契约 §3，Task 5 review 裁定）。
            if emo_control_method == 1 and voice_mode != "clone":
                raise ValueError("情感参考音频仅在克隆音色时可用")
            if voice_mode == "clone":
                if not cfg.supports_voice_clone:
                    raise ValueError("当前模型不支持克隆音色")
                await self._validate_tts_audio_assets(owner_id, list(input_asset_ids or []))
                if emo_control_method == 1 and len(input_asset_ids or []) < 2:
                    raise ValueError("情感参考音频缺失，请上传第二段音频或改用其他情绪控制方式")
            else:
                if input_asset_ids:
                    raise ValueError("当前音色模式不需要参考音频")
                mix = params.get("timber_weights")
                valid_voice_ids = {v.voice_id for v in cfg.voices}
                if mix:
                    if not cfg.supports_voice_mix:
                        raise ValueError("当前模型不支持音色混合")
                    _validate_timber_weights(mix, valid_voice_ids)
                else:
                    voice = str(params.get("voice") or "")
                    if voice not in valid_voice_ids:
                        raise ValueError("请选择音色")
            _validate_emo_vec(params.get("emo_vec"))
        elif kind == "text_generation":
            if n != 1:
                raise ValueError(f"n must be 1 for text_generation, got {n}")
            if not prompt_text:
                raise ValueError("请输入提示词")
            text_entry = get_by_logical_id(model_id)
            capacity = (
                sum(max(1, slot.max_count) for slot in text_entry.image_input_slots)
                if text_entry is not None
                else 0
            )
            if len(input_asset_ids or []) > capacity:
                raise ValueError(f"最多可附带 {capacity} 张图片")
            if params.get("video_list") or params.get("video_asset_id"):
                if text_entry is None or not text_entry.video_input_slots:
                    raise ValueError(TEXT_VIDEO_UNSUPPORTED_MESSAGE)
                await self._validate_text_video(owner_id=owner_id, params=params)

        missing_image_slots = _missing_required_image_slot_labels(
            model_id=model_id,
            input_asset_ids=list(input_asset_ids or []),
        )
        if missing_image_slots:
            raise ValueError(f"请上传：{' / '.join(missing_image_slots)}")

        await self._validate_h3_image_asset_extensions(
            model_id=model_id,
            input_asset_ids=list(input_asset_ids or []),
        )
        await self._validate_input_image_sizes(model_id, list(input_asset_ids or []))

        if is_gpt_image_2_death_combo(model_id, params):
            raise ValueError(GPT_IMAGE_2_DEATH_COMBO_MESSAGE)

        project_id = await resolve_active_or_default(self._session, project_id)
        return PreparedGeneration(prompt=prompt_text, params=params, project_id=project_id)

    async def create_generation(
        self,
        *,
        owner_id: uuid.UUID,
        kind: GenerationKind,
        model_id: str,
        prompt: str,
        params: dict[str, object],
        input_asset_ids: list[uuid.UUID] | None = None,
        project_id: uuid.UUID | None = None,
        creator_primary_team_id: uuid.UUID | None = None,
        creator_secondary_team_id: uuid.UUID | None = None,
        actor_role: str | None = None,
        canvas_node_run_id: uuid.UUID | None = None,
    ) -> Generation:
        prepared = await self.prepare_generation(
            owner_id=owner_id,
            kind=kind,
            model_id=model_id,
            prompt=prompt,
            params=params,
            input_asset_ids=input_asset_ids,
            project_id=project_id,
            creator_secondary_team_id=creator_secondary_team_id,
            actor_role=actor_role,
        )
        gen = Generation(
            user_id=owner_id,
            kind=kind,
            model_id=model_id,
            status="queued",
            # 与 policy 校验、worker 实际提交使用同一份规范化文本；否则正文达到
            # 边界后追加空格会先建 row，再被 provider last-mile 拒绝。
            prompt=prepared.prompt,
            params=prepared.params,
            input_asset_ids=list(input_asset_ids or []),
            output_asset_ids=[],
            queued_at=datetime.now(UTC),
            project_id=prepared.project_id,
            creator_primary_team_id=creator_primary_team_id,
            creator_secondary_team_id=creator_secondary_team_id,
            # 画布作品：与其他字段同一次插入；同一次节点运行重复插入撞部分唯一索引（spec §7.8）
            canvas_node_run_id=canvas_node_run_id,
        )
        self._session.add(gen)
        await self._session.commit()
        await self._session.refresh(gen)
        return gen

    async def _validate_input_image_sizes(self, model_id: str, ids: list[uuid.UUID]) -> None:
        entry = get_by_logical_id(model_id)
        if entry is None or not entry.image_input_slots or not ids:
            return
        slots = [
            (slot, index)
            for slot in entry.image_input_slots
            for index in range(max(1, slot.max_count))
        ]
        inputs = [
            (asset_id, slot, index)
            for asset_id, (slot, index) in zip(ids, slots, strict=False)
            if asset_id != NIL_ASSET_ID
        ]
        if not inputs:
            return
        rows = (
            await self._session.execute(
                select(Asset.id, Asset.size_bytes).where(
                    Asset.id.in_([asset_id for asset_id, _, _ in inputs]),
                    Asset.deleted_at.is_(None),
                )
            )
        ).all()
        sizes = {asset_id: size for asset_id, size in rows}
        errors: list[str] = []
        for asset_id, slot, index in inputs:
            size = sizes.get(asset_id)
            limit = slot.max_bytes or MAX_IMAGE_UPLOAD_BYTES
            if size is not None and size > limit:
                label = slot.label if slot.max_count <= 1 else f"{slot.label}第 {index + 1} 张"
                errors.append(
                    f"{label}不能超过 {limit / 1024 / 1024:.2f} MB"
                    f"（当前 {size / 1024 / 1024:.2f} MB）"
                )
        if errors:
            raise ValueError("；".join(errors) + "，请压缩或缩小图片后重新选择")

    async def _validate_qwen_image_references(self, ids: list[uuid.UUID]) -> None:
        # Discover reuse deliberately permits live cross-user images. Only the
        # browser metadata endpoint is owner-only; do not narrow generation rights.
        for asset_id in ids:
            asset = (
                await self._session.execute(
                    select(Asset).where(
                        Asset.id == asset_id,
                        Asset.kind == "image",
                        Asset.deleted_at.is_(None),
                    )
                )
            ).scalar_one_or_none()
            if asset is None:
                raise ValueError("参考图片已删除或不可用，请重新选择")
            if self._probe_reference_image:
                if self._storage is None:
                    raise ValueError("参考图片检查暂时失败，请稍后重试")
                result = await preflight_image_metadata(self._session, asset, self._storage)
                validate_qwen_image_metadata(
                    result.width, result.height, result.mime_type, result.size_bytes
                )
            else:
                # Canvas validation can hold its transaction/lock. Never do media
                # I/O here; worker validates original bytes before model submission.
                validate_qwen_image_metadata(
                    asset.width, asset.height, asset.mime_type, asset.size_bytes
                )

    async def _validate_h3_image_asset_extensions(
        self,
        *,
        model_id: str,
        input_asset_ids: list[uuid.UUID],
    ) -> None:
        """Block legacy object keys H3 would reject before row creation/enqueue."""
        if model_id not in H3_IMAGE_MODEL_IDS or not input_asset_ids:
            return
        real_ids = {asset_id for asset_id in input_asset_ids if asset_id != NIL_ASSET_ID}
        if not real_ids:
            return
        assets = (
            await self._session.execute(
                select(Asset).where(
                    Asset.id.in_(real_ids),
                    Asset.deleted_at.is_(None),
                    Asset.kind == "image",
                )
            )
        ).scalars()
        for asset in assets:
            validate_h3_image_storage_key_extension(asset.storage_key)

    async def _enforce_model_policy(
        self,
        *,
        model_id: str,
        kind: GenerationKind,
        actor_role: str,
        secondary_team_id: uuid.UUID | None,
    ) -> None:
        """create 二次拦截（spec §5.6），与 GET /models 过滤同口径：
        - admin（system_admin / team_admin）旁路全集（ADR-4）
        - mock 模型不进策略维度（spec §5.5）
        - 无团队 member 视为空集，一律拒（ADR-3）
        - 其余按二级团队策略 is_model_available 判定
        拒绝抛 PermissionError（路由层映射 403），产品文案不暴露工程术语。
        """
        if actor_role in _POLICY_BYPASS_ROLES:
            return
        if model_id.startswith("mock/"):
            return
        if secondary_team_id is None:
            raise PermissionError(MODEL_NOT_AVAILABLE_FOR_TEAM)
        policy = await TeamModelPolicyService(self._session).get_policy(secondary_team_id)
        if not is_model_available(
            derive_capability(kind),
            model_id,
            default_new_models=policy.default_new_models,
            disabled_model_ids=policy.disabled_model_ids,
        ):
            raise PermissionError(MODEL_NOT_AVAILABLE_FOR_TEAM)

    async def _validate_reference_video(
        self,
        *,
        owner_id: uuid.UUID,
        model_id: str,
        params: dict[str, object],
        input_asset_ids: list[uuid.UUID],
    ) -> None:
        is_seedance = model_id in SEEDANCE_REFERENCE_VIDEO_MODELS and bool(
            params.get("reference_video_url")
        )
        if not is_seedance and (model_id != "Kling-O3" or not params.get("video_list")):
            return
        model_label = "Seedance 2.0" if is_seedance else "Kling-O3"
        if (
            not is_seedance
            and is_kling_o3_feature_reference_video(params)
            and has_tail_frame_input(input_asset_ids)
        ):
            raise ValueError(KLING_O3_REFERENCE_VIDEO_TAIL_FRAME_ERROR)
        raw_asset_id = params.get("video_asset_id")
        if not raw_asset_id:
            # Historical generations and CLI callers may provide an external URL
            # without a durable Forge asset. Keep that compatibility path; its
            # dimensions can only be validated by the provider response fallback.
            return
        try:
            asset_id = uuid.UUID(str(raw_asset_id))
        except ValueError as exc:
            raise ValueError(f"{model_label} reference video asset id is invalid") from exc

        asset = (
            await self._session.execute(
                select(Asset).where(
                    Asset.id == asset_id,
                    Asset.owner_user_id == owner_id,
                    Asset.deleted_at.is_(None),
                    Asset.kind == "video",
                )
            )
        ).scalar_one_or_none()
        if asset is None:
            raise ValueError(f"{model_label} reference video asset not found")

        if is_seedance:
            if asset.width is not None and asset.height is not None:
                if violation := check_seedance_reference_video_pixels(asset.width, asset.height):
                    raise ValueError(violation.message)
            return

        if not self._probe_reference_video:
            if asset.width is not None and asset.height is not None:
                if violation := check_kling_o3_reference_video_dimensions(
                    asset.width, asset.height
                ):
                    raise ValueError(violation.message)

            duration = positive_float(asset.duration_seconds)
            if duration is not None and (
                violation := check_kling_o3_reference_video_duration(duration)
            ):
                raise ValueError(violation.message)
            frame_rate = positive_float((asset.extra_metadata or {}).get("video_fps"))
            if frame_rate is not None and (
                violation := check_kling_o3_reference_video_fps(frame_rate)
            ):
                raise ValueError(violation.message)
            return
        verified = await preflight_video_metadata(
            self._session, asset, self._storage or ObjectStorage(self._settings)
        )
        if violation := check_kling_o3_reference_video_dimensions(verified.width, verified.height):
            raise ValueError(violation.message)
        if violation := check_kling_o3_reference_video_duration(verified.duration_seconds):
            raise ValueError(violation.message)
        if violation := check_kling_o3_reference_video_fps(verified.frame_rate):
            raise ValueError(violation.message)

    async def _validate_text_video(self, *, owner_id: uuid.UUID, params: dict[str, object]) -> None:
        """文本生成带视频（接口约定 §5.2）：只收本人的站内
        视频素材。provider 会去下载 video_list 里的地址，所以不接受没有素材 id 的外链；worker 提交前
        按素材 id 重签，文本生成再换成按 worker 自己存储端点签的地址
        （_use_worker_download_url_for_text_video），这里收到的地址不会被用来下载；
        video_list 与 video_asset_id 不一致的文本生成 worker 也会拒绝。"""
        video_list = params.get("video_list")
        items = video_list if isinstance(video_list, list) else []
        urls = [item.get("video_url") for item in items if isinstance(item, dict)]
        try:
            asset_id = uuid.UUID(str(params.get("video_asset_id")))
        except ValueError as exc:
            raise ValueError(TEXT_VIDEO_INCOMPLETE_MESSAGE) from exc
        if len(items) != 1 or len(urls) != 1 or not isinstance(urls[0], str) or not urls[0].strip():
            raise ValueError(TEXT_VIDEO_INCOMPLETE_MESSAGE)
        asset = (
            await self._session.execute(
                select(Asset).where(
                    Asset.id == asset_id,
                    Asset.owner_user_id == owner_id,
                    Asset.deleted_at.is_(None),
                    Asset.kind == "video",
                )
            )
        ).scalar_one_or_none()
        if asset is None:
            raise ValueError(TEXT_VIDEO_MISSING_MESSAGE)
        duration = positive_float(asset.duration_seconds)
        low, high = TEXT_VIDEO_SECONDS
        if duration is not None and not low <= duration <= high:
            raise ValueError(f"视频时长需要在 {low:g}–{high:g} 秒之间（当前 {duration:.1f} 秒）")

    async def _validate_vidu_start_end_dimensions(
        self,
        *,
        model_id: str,
        input_asset_ids: list[uuid.UUID],
    ) -> None:
        if model_id != "Vidu/StartEnd2Video" or len(input_asset_ids) < 2:
            return
        first_id, tail_id = input_asset_ids[:2]
        if first_id == NIL_ASSET_ID or tail_id == NIL_ASSET_ID:
            return
        assets = (
            await self._session.execute(
                select(Asset).where(
                    Asset.id.in_((first_id, tail_id)),
                    Asset.deleted_at.is_(None),
                    Asset.kind == "image",
                )
            )
        ).scalars()
        by_id = {asset.id: asset for asset in assets}
        first = by_id.get(first_id)
        tail = by_id.get(tail_id)
        if (
            first is None
            or tail is None
            or first.width is None
            or first.height is None
            or tail.width is None
            or tail.height is None
        ):
            # 老资产可能没有尺寸 metadata；worker 会读取对象字节做最终兜底。
            return
        first_dimensions = (int(first.width), int(first.height))
        tail_dimensions = (int(tail.width), int(tail.height))
        if vidu_start_end_dimensions_compatible(first_dimensions, tail_dimensions):
            return
        raise ValueError(vidu_start_end_mismatch_message(first_dimensions, tail_dimensions))

    async def _validate_h3_reference_audio_duration(
        self,
        *,
        model_id: str,
        params: dict[str, object],
    ) -> None:
        """Reject known-invalid internal H3 audio before creating a queued row.

        Cached upload metadata is only a create-time fast reject. Missing
        metadata continues to the worker, and the worker re-probes every
        internal H3 audio object immediately before submit as the authority.
        A URL without ``audio_asset_id`` is a CLI/external URL and remains
        compatible because there is no internal object whose duration we can
        authoritatively inspect. Cross-user assets deliberately remain valid:
        Discover's "做同款" contract permits reading another user's live asset.
        """
        if model_id != "MiniMax-H3-R2V" or not params.get("reference_audio_url"):
            return
        raw_asset_id = params.get("audio_asset_id")
        if not raw_asset_id:
            return
        try:
            asset_id = uuid.UUID(str(raw_asset_id))
        except ValueError as exc:
            raise ValueError("MiniMax H3 参考音频 asset id 无效") from exc

        asset = (
            await self._session.execute(
                select(Asset).where(
                    Asset.id == asset_id,
                    Asset.deleted_at.is_(None),
                    Asset.kind == "audio",
                )
            )
        ).scalar_one_or_none()
        if asset is None:
            raise ValueError("MiniMax H3 参考音频不存在或不可用，请重新选择")

        duration = positive_float(asset.duration_seconds)
        if duration is None:
            return
        if violation := check_h3_reference_audio_duration(duration):
            raise ValueError(violation.message)

    async def _validate_tts_audio_assets(
        self, owner_id: uuid.UUID, input_asset_ids: list[uuid.UUID]
    ) -> None:
        """克隆模式参考音频校验：要求 ≥1 个本人未软删的 audio 资产。

        owner mismatch / 不存在 / kind 不对全部折进同一文案（防探测，与
        Kling-O3 reference video 同款口径）。
        """
        if not input_asset_ids:
            raise ValueError("克隆模式需要上传参考音频")
        unique_ids = set(input_asset_ids)
        found = (
            await self._session.execute(
                select(func.count())
                .select_from(Asset)
                .where(
                    Asset.id.in_(unique_ids),
                    Asset.owner_user_id == owner_id,
                    Asset.kind == "audio",
                    Asset.deleted_at.is_(None),
                )
            )
        ).scalar_one()
        if found < len(unique_ids):
            raise ValueError("参考音频不存在或不可用，请重新上传")

    async def _validate_digital_human_audio_asset(
        self, *, owner_id: uuid.UUID, asset_id: uuid.UUID
    ) -> None:
        asset = (
            await self._session.execute(
                select(Asset).where(
                    Asset.id == asset_id,
                    Asset.owner_user_id == owner_id,
                    Asset.deleted_at.is_(None),
                    Asset.kind == "audio",
                )
            )
        ).scalar_one_or_none()
        if asset is None:
            raise ValueError("数字人音频不存在或不可用，请重新选择")
        if asset.mime_type not in ALLOWED_AVATAR_AUDIO_MIMES:
            raise ValueError("数字人音频只支持 WAV / MP3 / M4A / AAC")
        if asset.size_bytes <= 0 or asset.size_bytes > MAX_AVATAR_AUDIO_UPLOAD_BYTES:
            raise ValueError("数字人音频须 ≤ 5 MB")
        duration = positive_float(asset.duration_seconds)
        if duration is not None and (
            duration < DIGITAL_HUMAN_AUDIO_MIN_SECONDS or duration > DIGITAL_HUMAN_AUDIO_MAX_SECONDS
        ):
            raise ValueError("数字人音频时长需要在 2-300 秒之间")

    async def get_generation(
        self, *, owner_id: uuid.UUID, generation_id: uuid.UUID
    ) -> Generation | None:
        result = await self._session.execute(
            select(Generation)
            .options(defer(Generation.provider_response))
            .where(
                Generation.id == generation_id,
                Generation.user_id == owner_id,
                Generation.deleted_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def get_generation_for_view(
        self, *, generation_id: uuid.UUID, include_provider_response: bool = False
    ) -> Generation | None:
        """跨用户读 generation:Discover「做同款」/ Library「再次生成」共用。

        权限模型与 /assets/{id}/download-url 一致 —— 已登录用户可读任意未软删
        generation;探测靠 UUIDv4 不可枚举 + 软删过滤即可。SSE 进度流仍走
        owner-only get_generation,避免跨用户订阅别人进度。
        """
        stmt = select(Generation)
        if not include_provider_response:
            stmt = stmt.options(defer(Generation.provider_response))
        result = await self._session.execute(
            stmt.where(
                Generation.id == generation_id,
                Generation.deleted_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def correct_project(
        self, *, generation_id: uuid.UUID, actor: User, project_id: uuid.UUID
    ) -> Generation:
        """任务级更正作品项目归属：级联 output assets，团队快照不动（ADR-6）。

        权限：owner / system_admin / 对 gen 团队快照有范围的 team_admin。
        未找到或越权一律 404（LookupError，防探测）；目标项目缺失/非 active 抛 ValueError。
        """
        gen = (
            await self._session.execute(
                select(Generation).where(
                    Generation.id == generation_id, Generation.deleted_at.is_(None)
                )
            )
        ).scalar_one_or_none()
        if gen is None:
            raise LookupError("generation not found")

        allowed = (
            gen.user_id == actor.id
            or actor.role == "system_admin"
            or (
                gen.creator_primary_team_id is not None
                and can_manage_primary_team(actor, gen.creator_primary_team_id)
            )
        )
        if not allowed:
            raise LookupError("generation not found")  # 404 防探测

        proj = (
            await self._session.execute(select(Project).where(Project.id == project_id))
        ).scalar_one_or_none()
        if proj is None or proj.status != "active":
            raise ValueError("target project must be an active project")

        before = {"project_id": str(gen.project_id) if gen.project_id else None}
        gen.project_id = project_id
        if gen.output_asset_ids:
            await self._session.execute(
                update(Asset)
                .where(
                    Asset.id.in_(list(gen.output_asset_ids)),
                    Asset.deleted_at.is_(None),
                )
                .values(project_id=project_id)
            )
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="generation.project.correct",
            target_type="generation",
            target_id=str(gen.id),
            before=before,
            after={"project_id": str(project_id)},
        )
        await self._session.commit()
        await self._session.refresh(gen)
        return gen

    async def list_generations(
        self,
        *,
        owner_id: uuid.UUID,
        limit: int = 20,
        before: datetime | None = None,
        before_id: uuid.UUID | None = None,
        since: datetime | None = None,
        kinds: list[GenerationKind] | None = None,
        statuses: Sequence[str] | None = None,
        project_ids: list[uuid.UUID] | None = None,
        has_outputs: bool = False,
        feed_visible: bool = False,
        origin: Literal["canvas"] | None = None,
    ) -> list[Generation]:
        """最近 N 条；可选 keyset 翻页 / 时间下界 / kind 多值过滤。

        - before: 仅返 created_at < before（用于「加载更多」翻页）
        - before_id: 与 before 联用按 (created_at, id) 二元 keyset，等值
          created_at 跨页不丢行（对齐 discover/favorite/reference cursor）；
          缺省退回单键行为，兼容旧客户端的裸时间戳 cursor（rolling deploy 间隙）
        - since: 仅返 created_at >= since（date filter 推到服务端）
        - kinds: 仅返 Generation.kind in kinds（None 即全部）
        - project_ids: 仅返 Generation.project_id in project_ids（None/空即全部，
          用于管理员用户作品页按项目筛选 F8）
        - has_outputs: True 时仅返「还有存活产物」的行（Library 是 asset 视图，
          零产物行永不展示却会占满 keyset 页面，把真作品挤出前几页导致前端
          空态死锁）。EXISTS 谓词带 owner_user_id 吃 ix_assets_owner_deleted
          索引；产物 owner 恒等于 generation owner（worker persist 落库不变式）
        - feed_visible: True 时按生成页作品流口径——在途（queued / running）/ 失败 /
          还有存活产物的行；产物全删的 succeeded 行不返。2026-08-28 生产实测
          /t2i 最近 100 条里 95 条是这种行，前端每页只剩 1–3 行可见 → sentinel
          连续翻页；谓词推到 SQL 后每页都是可见行。与 has_outputs 共用同一 EXISTS。
        - origin: "canvas" 时只返画布里生成的行（canvas_node_run_id 非空，我的作品「来源：画布」）
        """
        stmt = (
            select(Generation)
            .options(defer(Generation.provider_response))
            .where(Generation.user_id == owner_id, Generation.deleted_at.is_(None))
        )
        if before is not None and before_id is not None:
            stmt = stmt.where(tuple_(Generation.created_at, Generation.id) < (before, before_id))
        elif before is not None:
            stmt = stmt.where(Generation.created_at < before)
        if since is not None:
            stmt = stmt.where(Generation.created_at >= since)
        if kinds:
            stmt = stmt.where(Generation.kind.in_(kinds))
        if statuses:
            stmt = stmt.where(Generation.status.in_(statuses))
        if project_ids:
            stmt = stmt.where(Generation.project_id.in_(project_ids))
        if origin == "canvas":
            stmt = stmt.where(Generation.canvas_node_run_id.isnot(None))
        alive_outputs = exists(
            select(1).where(
                Asset.generation_id == Generation.id,
                Asset.owner_user_id == owner_id,
                Asset.source == "generated",
                Asset.deleted_at.is_(None),
            )
        )
        if has_outputs:
            stmt = stmt.where(alive_outputs)
        if feed_visible:
            stmt = stmt.where(
                or_(Generation.status.in_(["queued", "running", "failed"]), alive_outputs)
            )
        stmt = stmt.order_by(Generation.created_at.desc(), Generation.id.desc()).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_project_facets(self, *, owner_id: uuid.UUID) -> list[ProjectFacetOut]:
        """当前用户「有作品的项目」清单：Library 项目筛选选项。

        口径对齐 list_generations base WHERE（owner + 未软删）。按作品数 desc
        （最常用在前）再 name asc 稳定。停用项目只要用户有归属作品仍返回。
        """
        stmt = (
            select(
                Project.id,
                Project.name,
                Project.color,
                Project.icon_storage_key,
                func.count(Generation.id).label("count"),
            )
            .join(Generation, Generation.project_id == Project.id)
            .where(
                Generation.user_id == owner_id,
                Generation.deleted_at.is_(None),
            )
            .group_by(Project.id, Project.name, Project.color, Project.icon_storage_key)
            .order_by(func.count(Generation.id).desc(), Project.name.asc())
        )
        rows = (await self._session.execute(stmt)).all()
        return [
            ProjectFacetOut(
                project_id=r.id,
                name=r.name,
                color=r.color,
                icon_url=f"/api/v1/projects/{r.id}/icon" if r.icon_storage_key else None,
                count=r.count,
            )
            for r in rows
        ]


async def assemble_generation_outs(
    asset_service: AssetService, rows: list[Generation], *, viewer: User | None
) -> list[GenerationOut]:
    """rows → GenerationOut + 活体 output_assets 预览装配。

    供 generations 路由的 list 端点与 UsageService.get_user_works 共用，避免
    「批量取预览 + 过滤已软删 output + 回填 output_assets」三步逻辑两份漂移。
    viewer 是当前查看者（作品来源 canvas_ref 按它算能否在画布中打开）。
    """
    if not rows:
        return []
    all_ids: list[uuid.UUID | str] = [a for g in rows for a in g.output_asset_ids]
    previews = await asset_service.list_output_asset_previews(asset_ids=all_ids, viewer=viewer)
    alive = set(previews)
    out: list[GenerationOut] = []
    for g in rows:
        item = GenerationOut.model_validate(g)
        item.output_asset_ids = [a for a in item.output_asset_ids if str(a) in alive]
        item.output_assets = [previews[str(a)] for a in item.output_asset_ids]
        out.append(item)
    return out


_TTS_EMO_VEC_DIMENSIONS = 8
_TTS_EMO_VEC_DIM_MAX = 1.2
_TTS_EMO_VEC_SUM_MAX = 1.5
_TTS_TIMBER_WEIGHTS_MAX = 4
_TTS_TIMBER_WEIGHT_MIN = 1
_TTS_TIMBER_WEIGHT_MAX = 100


def _coerce_tts_emo_control_method(raw: object) -> int:
    """归一化 IndexTTS `emo_control_method`，让直接 API/CLI 传 "1"/1.0
    时仍触发 create 层的克隆/情感参考音频校验。
    """
    if raw is None or not isinstance(raw, int | float | str):
        return 0
    try:
        method = int(float(raw))
    except (TypeError, ValueError):
        return 0
    return method if method in (0, 1, 2, 3) else 0


def _validate_emo_vec(raw: object) -> None:
    """IndexTTS `emo_vec`：8 维、每维 [0,1.2]、总和 ≤1.5（spec §6.4）。

    上游对越界值不是干净 400 而是丑陋的 500 model_server_error（实证 spec
    §5.1 #4e），前后端必须严格双校验，不能指望上游给出友好错误。
    """
    if raw is None:
        return
    if not isinstance(raw, list | tuple) or len(raw) != _TTS_EMO_VEC_DIMENSIONS:
        raise ValueError(f"情绪向量需要 {_TTS_EMO_VEC_DIMENSIONS} 个数值")
    try:
        values = [float(x) for x in raw]
    except (TypeError, ValueError) as exc:
        raise ValueError("情绪向量数值格式错误") from exc
    if any(v < 0 or v > _TTS_EMO_VEC_DIM_MAX for v in values):
        raise ValueError(f"情绪向量单项数值需在 0-{_TTS_EMO_VEC_DIM_MAX} 之间")
    if sum(values) > _TTS_EMO_VEC_SUM_MAX:
        raise ValueError(f"情绪向量数值总和不能超过 {_TTS_EMO_VEC_SUM_MAX}")


def _validate_timber_weights(raw: object, valid_voice_ids: set[str]) -> None:
    """MiniMax `timber_weights` 音色混合：≤4 条，weight∈[1,100]，voice_id 须在音色表内。"""
    if not isinstance(raw, list | tuple):
        raise ValueError("音色混合参数格式错误")
    if len(raw) > _TTS_TIMBER_WEIGHTS_MAX:
        raise ValueError(f"音色混合最多支持 {_TTS_TIMBER_WEIGHTS_MAX} 个音色")
    for item in raw:
        if not isinstance(item, dict):
            raise ValueError("音色混合参数格式错误")
        voice_id = str(item.get("voice_id") or "")
        if voice_id not in valid_voice_ids:
            raise ValueError("音色混合包含未知音色")
        weight = item.get("weight")
        if not isinstance(weight, int | float) or isinstance(weight, bool):
            raise ValueError(
                f"音色混合权重需在 {_TTS_TIMBER_WEIGHT_MIN}-{_TTS_TIMBER_WEIGHT_MAX} 之间"
            )
        if not (_TTS_TIMBER_WEIGHT_MIN <= weight <= _TTS_TIMBER_WEIGHT_MAX):
            raise ValueError(
                f"音色混合权重需在 {_TTS_TIMBER_WEIGHT_MIN}-{_TTS_TIMBER_WEIGHT_MAX} 之间"
            )


def _all_image_slots_optional(model_id: str) -> bool:
    """r2v 这类「参考皆可选」形态判定（review Fix 1）：registry entry 存在，
    且它声明的 image_input_slots 非空、全部 required=False（wan2.7-r2v 只用
    参考视频、零参考图也合法）。命中时 create 层跳过空 input_asset_ids 检查，
    图或视频至少一项由 requires_reference_media 在建任务前独立校验；
    builder 仅作最后兜底，不能依赖它在入队后提示用户补素材。
    entry 不存在（mock / kling 数字人等不在 ucloud registry 的 model_id）或
    没有任何 image_input_slots 时一律 False，维持既有行为不变。
    """
    entry = get_by_logical_id(model_id)
    if entry is None or not entry.image_input_slots:
        return False
    return all(not slot.required for slot in entry.image_input_slots)


def _normalize_negative_prompt(params: dict[str, object]) -> None:
    """空白反向提示词视为未提供；非空文本以 trim 后的值入库/提交。"""
    raw = params.get("negative_prompt")
    if raw is None:
        return
    if not isinstance(raw, str):
        return
    value = raw.strip()
    if not value:
        params.pop("negative_prompt", None)
        return
    params["negative_prompt"] = value


def _normalized_top_level_prompt(*, model_id: str, prompt: str, params: dict[str, object]) -> str:
    """Return the exact top-level prompt that is persisted and submitted.

    Kling-O3 ignores ``input.prompt`` in multi-shot mode, so canonicalize it to
    the same short marker used by the frontend/provider instead of validating or
    storing stale text that has no upstream effect.
    """

    entry = get_by_logical_id(model_id)
    if entry is not None and entry.supports_multi_shot and params.get("multi_shot"):
        return KLING_O3_MULTI_SHOT_PLACEHOLDER
    return prompt.strip()


def _validate_generation_prompt_contract(
    *,
    kind: GenerationKind,
    model_id: str,
    prompt: str,
    params: dict[str, object],
) -> None:
    """统一使用 registry PromptPolicy；仅 mock 等非 UCloud 模型走产品兜底。"""
    entry = get_by_logical_id(model_id)
    if entry is not None:
        validate_prompt_contract(
            GenerationRequest(
                generation_id="preflight",
                kind=kind,
                model_id=model_id,
                prompt=prompt,
                params=params,
            ),
            entry,
        )
        return

    if kind == "digital_human":
        return
    if len(prompt) > NON_TTS_PROMPT_MAX_LENGTH:
        raise ValueError(f"prompt must be <= {NON_TTS_PROMPT_MAX_LENGTH} chars")
    if params.get("negative_prompt") is not None:
        raise ValueError(f"model_id {model_id} does not support negative_prompt")


def _validate_multi_prompt_lengths(*, model_id: str, params: dict[str, object]) -> None:
    """规范化并校验逐镜头提示词，防直接 API 绕过前端 512 字限制。"""
    if not params.get("multi_shot"):
        return
    entry = get_by_logical_id(model_id)
    if entry is None or not entry.supports_multi_shot:
        return
    items = params.get("multi_prompt")
    if not isinstance(items, list):
        return
    normalized_items: list[object] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            normalized_items.append(item)
            continue
        normalized_item = dict(item)
        value = item.get("prompt")
        if not isinstance(value, str):
            raise ValueError(f"multi_prompt[{index}].prompt must be a string")
        normalized_prompt = value.strip()
        if not normalized_prompt:
            raise ValueError(f"multi_prompt[{index}].prompt must not be empty")
        if len(normalized_prompt) > KLING_O3_MULTI_PROMPT_MAX_LENGTH:
            raise ValueError(
                f"multi_prompt[{index}] must be <= {KLING_O3_MULTI_PROMPT_MAX_LENGTH} chars"
            )
        normalized_item["prompt"] = normalized_prompt
        normalized_items.append(normalized_item)
    params["multi_prompt"] = normalized_items


def _missing_required_image_slot_labels(
    *,
    model_id: str,
    input_asset_ids: Sequence[uuid.UUID],
) -> list[str]:
    entry = get_by_logical_id(model_id)
    if entry is None or not entry.image_input_slots:
        return []

    missing: list[str] = []
    pos = 0
    for slot in entry.image_input_slots:
        cap = max(1, slot.max_count)
        slot_ids = input_asset_ids[pos : pos + cap]
        pos += cap
        if not slot.required:
            continue
        has_asset = any(asset_id != NIL_ASSET_ID for asset_id in slot_ids)
        if not has_asset:
            missing.append(slot.label)
    return missing
