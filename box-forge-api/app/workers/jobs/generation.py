"""generation 入口 — arq job: ping / run_generation / poll_generation + _enqueue_next_poll.

依赖方向: generation → persist (用 _build_input_assets / _finish_with_result)
       + notify (用 _record_failure / _publish_transient_upstream_warning /
                  _publish_running_progress)。
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from typing import Any, cast

from sqlalchemy import select, update

from app.canvas.wake import wake_after_generation
from app.core.input_assets import has_tail_frame_input, positive_float
from app.infra import thumbnails
from app.models import Asset, Generation
from app.observability.events import Event
from app.providers.base import GenerationKind, GenerationRequest, ProviderResult, ProviderTask
from app.providers.exceptions import (
    INTERNAL,
    INVALID_REQUEST,
    UPSTREAM_UNAVAILABLE,
    ProviderError,
    is_retryable_provider_error,
)
from app.providers.ucloud._common import parse_seed_value
from app.providers.ucloud._registry import get_by_logical_id
from app.providers.ucloud.doubao import (
    SEEDANCE_REFERENCE_VIDEO_MODELS,
    check_seedance_reference_video_pixels,
)
from app.providers.ucloud.hailuo import check_h3_reference_audio_duration
from app.providers.ucloud.kling import (
    KLING_O3_REFERENCE_VIDEO_TAIL_FRAME_ERROR,
    check_kling_o3_reference_video_dimensions,
    check_kling_o3_reference_video_duration,
    check_kling_o3_reference_video_fps,
    is_kling_o3_feature_reference_video,
)
from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_IDS
from app.services.asset_service import DEFAULT_URL_TTL_SECONDS
from app.services.provider_response_cleanup import sanitize_provider_response
from app.settings import get_settings
from app.workers.job_budget import MIN_RETRY_WINDOW_SECONDS, PROVIDER_STAGE_BUDGET_SECONDS
from app.workers.poll_timeouts import poll_timeouts

from .notify import (
    TERMINAL_STATUSES,
    _publish_running_progress,
    _publish_transient_upstream_warning,  # poll + submit retry 共用
    _record_failure,
)
from .persist import _build_input_assets, _finish_with_result

log = logging.getLogger(__name__)


def _now() -> float:
    return time.monotonic()


class _ProviderStageBudgetError(Exception):
    pass


async def _generate_within(provider: Any, request: GenerationRequest, seconds: float) -> Any:
    """调一次 provider.generate，到预算点还没返回就取消请求。

    同步视频预处理须协作 kill/reap 子进程再退出；仅 shield/drain 等工具自然结束
    可能撞 ARQ 外层取消，令此处 timeout 无法翻译取消，漏掉后续失败记录。
    """
    try:
        async with asyncio.timeout(max(seconds, 0.0)) as scope:
            return await provider.generate(request)
    except TimeoutError:
        if scope.expired():
            raise _ProviderStageBudgetError from None
        raise


def _rewrite_upstream_input_urls(params: dict[str, Any], storage: Any) -> None:
    """把浏览器代理 URL 改回上游更稳定的对象存储公网直链。"""
    for key in ("video_url", "audio_url", "reference_video_url", "reference_audio_url"):
        value = params.get(key)
        if isinstance(value, str):
            params[key] = storage.rewrite_proxy_to_public(value)

    video_list = params.get("video_list")
    if isinstance(video_list, list):
        for item in video_list:
            if isinstance(item, dict) and isinstance(item.get("video_url"), str):
                item["video_url"] = storage.rewrite_proxy_to_public(item["video_url"])


def _video_list_url_items(params: dict[str, Any]) -> list[dict[str, Any]]:
    """``video_list`` 里带地址的项（原对象，调用方就地改写）。"""
    raw_video_list = params.get("video_list")
    if not isinstance(raw_video_list, list):
        return []
    return [
        item
        for item in raw_video_list
        if isinstance(item, dict) and isinstance(item.get("video_url"), str)
    ]


async def _load_live_media_asset(
    session: Any,
    raw_asset_id: Any,
    *,
    media_kind: str,
    asset_id_key: str,
) -> Asset:
    """按 asset id 取未删除、类型相符的素材；取不到就按请求有问题处理，不签任何地址。"""
    try:
        asset_id = uuid.UUID(str(raw_asset_id))
    except ValueError as exc:
        raise ProviderError(
            INVALID_REQUEST,
            f"{media_kind} asset id is invalid",
            raw={asset_id_key: str(raw_asset_id)},
        ) from exc
    asset = await session.get(Asset, asset_id)
    if asset is None or asset.deleted_at is not None or asset.kind != media_kind:
        raise ProviderError(
            INVALID_REQUEST,
            f"{media_kind} asset not found or deleted",
            raw={asset_id_key: str(asset_id)},
        )
    return cast(Asset, asset)


async def _refresh_internal_media_urls(
    session: Any,
    storage: Any,
    params: dict[str, Any],
) -> None:
    """内部视频/音频按 durable asset_id 现场重签，避免持久化 URL 已过期。

    无 asset_id 的 URL 仍视为 CLI/外部直链，交给后续 proxy rewrite 兼容处理。
    ``video_list`` 当前内部 picker 契约是单视频；多视频没有一一对应的 asset id，
    因而不在这里猜测性覆盖。
    """
    media_specs = (
        ("video", "video_asset_id", ("video_url", "reference_video_url")),
        ("audio", "audio_asset_id", ("audio_url", "reference_audio_url")),
    )
    for media_kind, asset_id_key, top_level_url_keys in media_specs:
        raw_asset_id = params.get(asset_id_key)
        if not raw_asset_id:
            continue

        target_keys = [key for key in top_level_url_keys if isinstance(params.get(key), str)]
        video_list_items = _video_list_url_items(params) if media_kind == "video" else []
        target_count = len(target_keys) + len(video_list_items)
        if target_count == 0:
            continue
        if target_count > 1:
            raise ProviderError(
                INVALID_REQUEST,
                f"{media_kind} asset id maps to multiple URL inputs",
                raw={asset_id_key: str(raw_asset_id)},
            )

        asset = await _load_live_media_asset(
            session, raw_asset_id, media_kind=media_kind, asset_id_key=asset_id_key
        )
        fresh_url = await storage.create_presigned_download_url(
            key=asset.storage_key,
            expires_in=DEFAULT_URL_TTL_SECONDS,
            for_upstream=True,
        )
        for key in target_keys:
            params[key] = fresh_url
        if video_list_items:
            video_list_items[0]["video_url"] = fresh_url


async def _use_worker_download_url_for_text_video(
    session: Any,
    storage: Any,
    gen: Generation,
    params: dict[str, Any],
) -> None:
    """带视频的文本生成：视频由 worker 自己下载再内联给模型，不是交给上游回拉。

    ``_refresh_internal_media_urls`` 签的是给上游用的公网地址，worker 容器里不一定连得上
    （本地栈公网端点是 localhost:9000，容器里的 localhost 是它自己）。这里按 worker 自己读写
    对象用的存储端点再签一次，覆盖 ``video_list`` 里那一项。素材核对与重签那一步是同一个
    函数；其他生成类型不进这里，照旧把给上游的地址交出去。

    ``video_list`` 与 ``video_asset_id`` 必须同在或同无：缺一个就拒绝，不然 provider 会下载
    调用方给的地址。
    """
    if gen.kind != "text_generation":
        return
    raw_asset_id = params.get("video_asset_id")
    items = _video_list_url_items(params)
    if not raw_asset_id and not items:
        return
    if not items:
        raise ProviderError(
            INVALID_REQUEST,
            "video asset id has no URL input to re-sign",
            raw={"video_asset_id": str(raw_asset_id)},
        )
    if not raw_asset_id:
        raise ProviderError(
            INVALID_REQUEST,
            "video URL input has no video asset id",
            raw={"video_url_count": len(items)},
        )
    asset = await _load_live_media_asset(
        session, raw_asset_id, media_kind="video", asset_id_key="video_asset_id"
    )
    # 滚动升级时旧 API 仍可接收任意 params；提交时的归属校验不能替代消费时校验。
    if asset.owner_user_id != gen.user_id:
        raise ProviderError(INVALID_REQUEST, "video asset not found or deleted")
    items[0]["video_url"] = await storage.create_presigned_worker_download_url(
        key=asset.storage_key,
        expires_in=DEFAULT_URL_TTL_SECONDS,
    )


async def _resolve_tts_audio_url(
    req_params: dict[str, Any], storage: Any, *, owner_id: Any
) -> None:
    """数字人 TTS 锁定复用：把试听 token 解析成 US3 上游直链当 sound_file。

    调用方只应在 gen.kind == "digital_human" 时调用（call site 已 gate）。
    这里再复核一次 owner 前缀（纵深防御：worker 与 create 是两条独立路径，
    create 时的 owner 校验不能替代 worker 侧校验）——token 前缀与 owner_id
    不匹配（跨用户 / 伪造）→ 抛 ProviderError，走 _record_failure（非 retry，
    是用户侧数据问题）。

    token 存在但对象缺失（试听过期/被清理）→ 同样抛 ProviderError。
    """
    token = req_params.get("tts_audio_token")
    if not token:
        return
    key = str(token)
    if not key.startswith(f"tts-previews/{owner_id}/"):
        raise ProviderError(INVALID_REQUEST, "试听语音已过期，请重新试听后再生成")
    if not await storage.head_object(key):
        raise ProviderError(INVALID_REQUEST, "试听语音已过期，请重新试听后再生成")
    req_params["tts_audio_url"] = await storage.create_presigned_download_url(
        key, for_upstream=True
    )


async def _validate_reference_video_metadata(
    session: Any,
    storage: Any,
    gen: Generation,
    params: dict[str, Any],
) -> None:
    """Validate reference video against worker-probed durable video metadata.

    Browser/API metadata is only a service-side fast-reject cache. The worker
    trusts it only when a current probe marker proves that these four fields
    came from one combined ffprobe invocation over the durable object.
    """
    is_seedance = gen.model_id in SEEDANCE_REFERENCE_VIDEO_MODELS and bool(
        params.get("reference_video_url")
    )
    if not is_seedance and (gen.model_id != "Kling-O3" or not params.get("video_list")):
        return
    model_label = "Seedance 2.0" if is_seedance else "Kling-O3"
    raw_asset_id = params.get("video_asset_id")
    if not raw_asset_id:
        # Historical generations and CLI callers may intentionally use an
        # external URL. There is no durable object to probe in that path.
        return
    try:
        asset_id = uuid.UUID(str(raw_asset_id))
    except ValueError as exc:
        raise ProviderError(
            INVALID_REQUEST,
            f"{model_label} reference video asset id is invalid",
            raw={"video_asset_id": str(raw_asset_id)},
        ) from exc

    asset = await session.get(Asset, asset_id)
    if asset is None or asset.deleted_at is not None or asset.kind != "video":
        raise ProviderError(
            INVALID_REQUEST,
            f"{model_label} reference video asset not found",
            raw={"video_asset_id": str(asset_id)},
        )

    width = asset.width if asset.width is not None and asset.width > 0 else None
    height = asset.height if asset.height is not None and asset.height > 0 else None
    duration = positive_float(asset.duration_seconds)
    frame_rate = positive_float((asset.extra_metadata or {}).get("video_fps"))
    metadata_is_verified = (
        (asset.extra_metadata or {}).get(thumbnails.VIDEO_METADATA_PROBE_VERSION_KEY)
        == thumbnails.VIDEO_METADATA_PROBE_VERSION
        and width is not None
        and height is not None
        and duration is not None
        and frame_rate is not None
    )

    if not metadata_is_verified:
        try:
            blob = await storage.get_object_bytes(asset.storage_key)
        except Exception as exc:
            log.warning(
                "reference_video_storage_read_failed generation_id=%s asset_id=%s err=%s",
                gen.id,
                asset.id,
                exc,
            )
            raise ProviderError(
                INTERNAL,
                f"{model_label} reference video could not be loaded for validation",
                raw={"video_asset_id": str(asset.id)},
            ) from exc

        try:
            probed = await asyncio.to_thread(thumbnails.probe_video_metadata, blob)
        except thumbnails.VideoMetadataUnreadableError as exc:
            log.warning(
                "reference_video_unreadable generation_id=%s asset_id=%s err=%s",
                gen.id,
                asset.id,
                exc,
            )
            raise ProviderError(
                INVALID_REQUEST,
                f"{model_label} reference video metadata could not be read; please re-upload",
                raw={"video_asset_id": str(asset.id)},
            ) from exc
        except Exception as exc:
            log.warning(
                "reference_video_metadata_probe_failed generation_id=%s asset_id=%s err=%s",
                gen.id,
                asset.id,
                exc,
            )
            raise ProviderError(
                INTERNAL,
                f"{model_label} reference video metadata probe failed",
                raw={"video_asset_id": str(asset.id)},
            ) from exc

        width = probed.width
        height = probed.height
        duration = positive_float(probed.duration_seconds)
        frame_rate = positive_float(probed.frame_rate)
        if width is None or height is None or duration is None or frame_rate is None:
            raise ProviderError(
                INVALID_REQUEST,
                f"{model_label} reference video metadata could not be read; please re-upload",
                raw={
                    "video_asset_id": str(asset.id),
                    "video_width": width,
                    "video_height": height,
                    "duration_seconds": duration,
                    "video_fps": frame_rate,
                },
            )

        # Persist ffprobe truth before enforcing the range so later create
        # requests can fast-reject this same durable object without re-probing.
        asset.width = width
        asset.height = height
        asset.duration_seconds = duration
        asset.extra_metadata = {
            **(asset.extra_metadata or {}),
            "video_fps": frame_rate,
            thumbnails.VIDEO_METADATA_PROBE_VERSION_KEY: (thumbnails.VIDEO_METADATA_PROBE_VERSION),
        }
        await session.commit()

    assert width is not None
    assert height is not None
    assert duration is not None
    assert frame_rate is not None
    violations = (
        (check_seedance_reference_video_pixels(width, height),)
        if is_seedance
        else (
            check_kling_o3_reference_video_dimensions(width, height),
            check_kling_o3_reference_video_duration(duration),
            check_kling_o3_reference_video_fps(frame_rate),
        )
    )
    for violation in violations:
        if violation is None:
            continue
        raise ProviderError(
            INVALID_REQUEST,
            violation.message,
            raw={"video_asset_id": str(asset.id), **violation.details},
        )


async def _validate_h3_reference_audio_duration(
    session: Any,
    storage: Any,
    gen: Generation,
    params: dict[str, Any],
) -> None:
    """Probe every internal H3 audio object and validate the measured duration.

    ``Asset.duration_seconds`` may originate from browser metadata, so it is
    never authoritative at submit time. The worker always reads the durable
    object, probes it with ffprobe, and persists that measured value before
    enforcing H3's 2-15 second contract.
    """
    if gen.model_id != "MiniMax-H3-R2V" or not params.get("reference_audio_url"):
        return
    raw_asset_id = params.get("audio_asset_id")
    if not raw_asset_id:
        # CLI/external URLs have no internal durable asset to inspect.
        return
    try:
        asset_id = uuid.UUID(str(raw_asset_id))
    except ValueError as exc:
        raise ProviderError(
            INVALID_REQUEST,
            "MiniMax H3 参考音频 asset id 无效",
            raw={"audio_asset_id": str(raw_asset_id)},
        ) from exc

    asset = await session.get(Asset, asset_id)
    # Discover "做同款" intentionally permits another user's live asset;
    # worker authorization follows the same cross-user read contract.
    if asset is None or asset.deleted_at is not None or asset.kind != "audio":
        raise ProviderError(
            INVALID_REQUEST,
            "MiniMax H3 参考音频不存在或不可用，请重新选择",
            raw={"audio_asset_id": str(asset_id)},
        )

    try:
        blob = await storage.get_object_bytes(asset.storage_key)
        probed = await asyncio.to_thread(thumbnails.probe_audio_duration_seconds, blob)
        duration = positive_float(probed)
    except Exception as exc:
        log.warning(
            "h3_reference_audio_duration_probe_failed generation_id=%s asset_id=%s err=%s",
            gen.id,
            asset.id,
            exc,
        )
        raise ProviderError(
            INVALID_REQUEST,
            "MiniMax H3 参考音频时长无法识别，请重新上传",
            raw={"audio_asset_id": str(asset.id)},
        ) from exc
    if duration is None:
        raise ProviderError(
            INVALID_REQUEST,
            "MiniMax H3 参考音频时长无法识别，请重新上传",
            raw={"audio_asset_id": str(asset.id)},
        )

    # Persist ffprobe's truth even when it is outside H3's range, so future
    # create requests can fail immediately using the corrected cached value.
    asset.duration_seconds = duration
    await session.commit()

    if violation := check_h3_reference_audio_duration(duration):
        raise ProviderError(
            INVALID_REQUEST,
            violation.message,
            raw={"audio_asset_id": str(asset.id), **violation.details},
        )


def _validate_kling_o3_reference_video_tail_frame(
    gen: Generation,
    params: dict[str, Any],
) -> None:
    if (
        gen.model_id == "Kling-O3"
        and is_kling_o3_feature_reference_video(params)
        and has_tail_frame_input(list(gen.input_asset_ids or []))
    ):
        raise ProviderError(
            INVALID_REQUEST,
            KLING_O3_REFERENCE_VIDEO_TAIL_FRAME_ERROR,
            raw={
                "input_asset_ids": [str(x) for x in gen.input_asset_ids],
                "unsupported_combination": "video_list+image_tail",
            },
        )


async def ping(ctx: dict[str, Any], message: str) -> dict[str, str]:
    """toy job：用于 Phase 1 验证 worker 与 redis 串通。"""
    return {
        "echo": message,
        "received_at": datetime.now(UTC).isoformat(),
    }


async def _load_generation(session: Any, generation_id: str | uuid.UUID) -> Generation | None:
    gen_id = generation_id if isinstance(generation_id, uuid.UUID) else uuid.UUID(generation_id)
    result = (
        await session.execute(select(Generation).where(Generation.id == gen_id))
    ).scalar_one_or_none()
    return cast(Generation | None, result)


async def _record_failure_by_id(
    *,
    session_factory: Any,
    generation_id: uuid.UUID,
    channel: str,
    event_bus: Any,
    error_code: str,
    error_message: str,
    raw: Any,
    response_headers: dict[str, str] | None = None,
    http_status: int | None = None,
) -> dict[str, str]:
    async with session_factory() as session:
        gen = await _load_generation(session, generation_id)
        if gen is None:
            return {"status": "missing"}
        if gen.status in TERMINAL_STATUSES:
            # arq 重投双链:另一条链已写终态,早退省掉全部副作用。
            # 真正的竞态窗口由 _record_failure 内的 guarded UPDATE 兜底。
            return {"status": "skip"}
        return await _record_failure(
            session,
            gen,
            channel,
            event_bus,
            error_code,
            error_message,
            raw,
            response_headers=response_headers,
            http_status=http_status,
        )


async def _finish_with_result_by_id(
    *,
    session_factory: Any,
    generation_id: uuid.UUID,
    channel: str,
    event_bus: Any,
    storage: Any,
    result: ProviderResult,
    arq_pool: Any | None = None,
) -> dict[str, str]:
    async with session_factory() as session:
        gen = await _load_generation(session, generation_id)
        if gen is None:
            return {"status": "missing"}
        if gen.status in TERMINAL_STATUSES:
            # 同 _record_failure_by_id 的早退:连 asset 持久化都不再做,
            # 防重复 upload + 重复 asset_added SSE。
            return {"status": "skip"}
        return await _finish_with_result(
            session, gen, channel, event_bus, storage, result, arq_pool=arq_pool
        )


async def _run_generation(ctx: dict[str, Any], generation_id: str) -> dict[str, str]:
    """跑一次 generation：取 generation → 调 provider → 同步落库 / 异步入轮询。"""
    deadline = _now() + PROVIDER_STAGE_BUDGET_SECONDS
    session_factory = ctx["session_factory"]
    storage = ctx["storage"]
    event_bus = ctx["event_bus"]
    registry = ctx["registry"]
    channel = f"gen:{generation_id}:events"

    async with session_factory() as session:
        gen = await _load_generation(session, generation_id)
        if gen is None:
            return {"status": "missing"}
        if gen.status in TERMINAL_STATUSES:
            return {"status": "skip"}
        if gen.external_id:
            # 恢复路径带去重 job_id:被 kill 的原 poll job(attempt 1)若还在
            # 队里/在跑,arq 对同 id 直接拒绝,不再起第二条并行链。
            arq_pool = ctx["arq_pool"]
            await arq_pool.enqueue_job(
                "poll_generation",
                str(gen.id),
                1,
                _defer_by=timedelta(),
                _job_id=f"poll:{gen.id}:1",
            )
            return {"status": "polling"}
        if gen.status != "queued":
            if gen.status == "running":
                # 中断恢复：running 且无 external_id = 上一只 worker 在 provider 返回
                # （或写入 external_id）前被 kill / job_timeout。没有任何轮询链会再
                # 推进它，skip 会让它永久卡 running —— 立即转 failed 让用户重试。
                # （external_id 已写入的异步路径恢复走上面的 poll 分支。）
                return await _record_failure(
                    session,
                    gen,
                    channel,
                    event_bus,
                    "worker_interrupted",
                    "worker interrupted before provider returned; job was re-delivered",
                    None,
                )
            return {"status": "skip"}

        try:
            provider = registry.resolve(gen.model_id)
            model_kind = registry.model_kind(gen.model_id)
        except KeyError as exc:
            return await _record_failure(
                session,
                gen,
                channel,
                event_bus,
                INTERNAL,
                str(exc)[:512],
                None,
            )
        if model_kind != gen.kind:
            return await _record_failure(
                session,
                gen,
                channel,
                event_bus,
                INTERNAL,
                f"model_id {gen.model_id} is {model_kind}, cannot run {gen.kind}",
                None,
            )

        started_at = datetime.now(UTC)
        transition = await session.execute(
            update(Generation)
            .where(
                Generation.id == gen.id,
                Generation.status == "queued",
                Generation.external_id.is_(None),
            )
            .values(status="running", started_at=started_at)
            .returning(Generation.id)
        )
        if transition.scalar_one_or_none() is None:
            await session.rollback()
            fresh = await _load_generation(session, generation_id)
            if fresh is None:
                return {"status": "missing"}
            if fresh.external_id:
                arq_pool = ctx["arq_pool"]
                await arq_pool.enqueue_job(
                    "poll_generation",
                    str(fresh.id),
                    1,
                    _defer_by=timedelta(),
                    _job_id=f"poll:{fresh.id}:1",
                )
                return {"status": "polling"}
            return {"status": "skip"}
        gen.status = "running"
        gen.started_at = started_at
        await session.commit()
        try:
            await event_bus.publish(channel, Event(type="status", payload={"state": "running"}))
        except Exception as exc:
            log.warning("run_generation_status_publish_failed generation_id=%s err=%s", gen.id, exc)

        submit_settings = get_settings()
        gen_id = gen.id
        model_id = gen.model_id

        failure_stage = None
        try:
            # 上游直接访问视频的对象存储地址，绕过面向浏览器的代理。
            req_params = deepcopy(gen.params or {})
            # Seeds remain decimal strings in persisted generations (int64-safe reuse).
            # Qwen3 has an int32 JSON contract, so adapt only the worker request copy.
            if gen.model_id in QWEN_IMAGE_3_IDS and "seed" in req_params:
                entry = get_by_logical_id(gen.model_id)
                assert entry is not None
                failure_stage = "input_validation"
                try:
                    req_params["seed"] = parse_seed_value(req_params["seed"], entry)
                except ValueError as exc:
                    raise ProviderError(INVALID_REQUEST, str(exc)) from exc
            await _validate_h3_reference_audio_duration(session, storage, gen, req_params)
            await _refresh_internal_media_urls(session, storage, req_params)
            _rewrite_upstream_input_urls(req_params, storage)
            await _use_worker_download_url_for_text_video(session, storage, gen, req_params)
            if gen.kind == "digital_human":
                await _resolve_tts_audio_url(req_params, storage, owner_id=gen.user_id)
            _validate_kling_o3_reference_video_tail_frame(gen, req_params)
            failure_stage = "input_validation"
            input_assets = await _build_input_assets(session, storage, gen)
            await _validate_reference_video_metadata(session, storage, gen, req_params)
            request = GenerationRequest(
                generation_id=str(gen.id),
                kind=cast(GenerationKind, gen.kind),
                model_id=gen.model_id,
                prompt=gen.prompt,
                params=req_params,
                input_assets=input_assets,
            )
        except ProviderError as exc:
            # _build_input_assets 阶段错误（asset 缺失等）不进 retry —— 是我们这侧问题
            return await _record_failure(
                session,
                gen,
                channel,
                event_bus,
                exc.error_code,
                exc.message,
                exc.raw,
                response_headers=exc.response_headers,
                http_status=exc.http_status,
                failure_stage=failure_stage,
            )
        except Exception as exc:
            return await _record_failure(
                session,
                gen,
                channel,
                event_bus,
                INTERNAL,
                str(exc)[:512],
                None,
                failure_stage=failure_stage,
            )

    # provider.generate retry loop —— 火山 DCDN 边缘瞬时 502 很常见（实测 1.25s
    # 内就返 502），3 次指数退避（1s/4s/16s，×4 递增）大概率消化掉。
    # - retryable: UPSTREAM_UNAVAILABLE（is_retryable_provider_error 判定）
    # - 非 retryable: 4xx / content_filtered / unauthorized → 立即 fail
    # retry 期间向 SSE 推 transient_upstream_warning 让用户看到「卡一下但还在跑」。
    # 调用和重试共用 job_budget 的预算：剩余不足一个重试窗口就不再重试；每次调用最多
    # 等到预算点，到点仍未返回就取消。保证调模型阶段在 arq job_timeout 之前收尾（保存
    # 结果阶段另算，见 job_budget）。
    max_attempts = submit_settings.submit_retry_attempts + 1
    delay = submit_settings.submit_retry_initial_delay_seconds
    result = None
    last_exc: ProviderError | None = None
    for attempt in range(1, max_attempts + 1):
        attempt_started = _now()
        try:
            result = await _generate_within(provider, request, deadline - attempt_started)
            last_exc = None
            break
        except _ProviderStageBudgetError:
            log.warning(
                "generation_budget_exhausted generation_id=%s model_id=%s attempt=%s "
                "attempt_seconds=%.0f previous_error=%s",
                gen_id,
                model_id,
                attempt,
                _now() - attempt_started,
                last_exc.message if last_exc else "-",
            )
            last_exc = ProviderError(
                UPSTREAM_UNAVAILABLE,
                f"upstream did not respond within the {PROVIDER_STAGE_BUDGET_SECONDS:.0f}s "
                f"time budget (attempt {attempt}); request cancelled",
            )
            break
        except ProviderError as exc:
            last_exc = exc
            if not is_retryable_provider_error(exc) or attempt == max_attempts:
                break
            attempt_seconds = _now() - attempt_started
            remaining = deadline - _now() - delay
            if remaining < MIN_RETRY_WINDOW_SECONDS:
                log.warning(
                    "generation_retry_skipped_budget generation_id=%s model_id=%s attempt=%s "
                    "attempt_seconds=%.0f remaining_seconds=%.0f",
                    gen_id,
                    model_id,
                    attempt,
                    attempt_seconds,
                    remaining,
                )
                break
            await _publish_transient_upstream_warning(
                channel,
                event_bus,
                exc,
                generation_id=gen_id,
                model_id=model_id,
                attempt=attempt,
            )
            await asyncio.sleep(delay)
            delay *= 4
        except Exception as exc:
            return await _record_failure_by_id(
                session_factory=session_factory,
                generation_id=gen_id,
                channel=channel,
                event_bus=event_bus,
                error_code=INTERNAL,
                error_message=str(exc)[:512],
                raw=None,
            )
    if last_exc is not None:
        return await _record_failure_by_id(
            session_factory=session_factory,
            generation_id=gen_id,
            channel=channel,
            event_bus=event_bus,
            error_code=last_exc.error_code,
            error_message=last_exc.message,
            raw=last_exc.raw,
            response_headers=last_exc.response_headers,
            http_status=last_exc.http_status,
        )
    assert result is not None

    if isinstance(result, ProviderTask):
        async with session_factory() as session:
            gen = await _load_generation(session, gen_id)
            if gen is None:
                return {"status": "missing"}
            gen.external_id = result.external_id
            gen.provider_response = sanitize_provider_response(result.raw_response)
            await session.commit()
        arq_pool = ctx["arq_pool"]
        settings = get_settings()
        await arq_pool.enqueue_job(
            "poll_generation",
            str(gen_id),
            1,
            _defer_by=timedelta(seconds=settings.video_poll_initial_delay_seconds),
            _job_id=f"poll:{gen_id}:1",
        )
        return {"status": "polling"}

    assert isinstance(result, ProviderResult)
    return await _finish_with_result_by_id(
        session_factory=session_factory,
        generation_id=gen_id,
        channel=channel,
        event_bus=event_bus,
        storage=storage,
        result=result,
        # ctx 里 arq_pool 在此同步成功路径非必需键——一些测试用不带 arq_pool
        # 的精简 ctx 直接调 run_generation;.get() 让智能标签 enqueue 静默跳过
        # 而不 KeyError,不影响主链路。
        arq_pool=ctx.get("arq_pool"),
    )


async def _poll_generation(ctx: dict[str, Any], generation_id: str, attempt: int) -> dict[str, str]:
    """异步 generation 轮询。幂等 + 超时 + 退避自调度。"""
    session_factory = ctx["session_factory"]
    storage = ctx["storage"]
    event_bus = ctx["event_bus"]
    registry = ctx["registry"]
    arq_pool = ctx["arq_pool"]
    settings = get_settings()
    channel = f"gen:{generation_id}:events"

    async with session_factory() as session:
        gen = await _load_generation(session, generation_id)
        if gen is None:
            return {"status": "missing"}
        if gen.status in TERMINAL_STATUSES:
            return {"status": "skip"}
        gen_id = gen.id
        kind = gen.kind
        model_id = gen.model_id
        external_id = gen.external_id or ""
        if not external_id:
            return await _record_failure(
                session,
                gen,
                channel=channel,
                event_bus=event_bus,
                error_code=INTERNAL,
                error_message="poll_generation missing external_id",
                raw=None,
            )

        # 兜底：某些测试/驱动可能回读 naive datetime，统一补 UTC。
        started = gen.started_at or gen.queued_at or datetime.now(UTC)
        if started.tzinfo is None:
            started = started.replace(tzinfo=UTC)
        elapsed_s = (datetime.now(UTC) - started).total_seconds()
        timeout_minutes = poll_timeouts(settings).for_kind(kind)
        timed_out = elapsed_s > timeout_minutes * 60
        timeout_message = f"polling timeout after {timeout_minutes} min"

        provider = registry.resolve(model_id)

    try:
        status = await provider.fetch_status(external_id)
    except ProviderError as exc:
        if is_retryable_provider_error(exc):
            if timed_out:
                return await _record_failure_by_id(
                    session_factory=session_factory,
                    generation_id=gen_id,
                    channel=channel,
                    event_bus=event_bus,
                    error_code=UPSTREAM_UNAVAILABLE,
                    error_message=timeout_message,
                    raw=exc.raw,
                    response_headers=exc.response_headers,
                    http_status=exc.http_status,
                )
            await _publish_transient_upstream_warning(
                channel,
                event_bus,
                exc,
                generation_id=gen_id,
                model_id=model_id,
                attempt=attempt,
            )
            await _enqueue_next_poll(arq_pool, settings, gen_id, attempt)
            return {"status": "polling"}
        return await _record_failure_by_id(
            session_factory=session_factory,
            generation_id=gen_id,
            channel=channel,
            event_bus=event_bus,
            error_code=exc.error_code,
            error_message=exc.message,
            raw=exc.raw,
            response_headers=exc.response_headers,
            http_status=exc.http_status,
        )
    except Exception as exc:
        return await _record_failure_by_id(
            session_factory=session_factory,
            generation_id=gen_id,
            channel=channel,
            event_bus=event_bus,
            error_code=INTERNAL,
            error_message=str(exc)[:512],
            raw=None,
        )

    if status.state == "running":
        if timed_out:
            return await _record_failure_by_id(
                session_factory=session_factory,
                generation_id=gen_id,
                channel=channel,
                event_bus=event_bus,
                error_code=UPSTREAM_UNAVAILABLE,
                error_message=timeout_message,
                raw=status.raw_response,
                response_headers=status.response_headers,
                http_status=status.http_status,
            )
        await _publish_running_progress(channel, event_bus, status.progress)
        await _enqueue_next_poll(arq_pool, settings, gen_id, attempt)
        return {"status": "polling"}

    if status.state == "failed":
        return await _record_failure_by_id(
            session_factory=session_factory,
            generation_id=gen_id,
            channel=channel,
            event_bus=event_bus,
            error_code=status.error_code or INTERNAL,
            error_message=status.error_message or "provider reported failure",
            raw=status.raw_response,
            response_headers=status.response_headers,
            http_status=status.http_status,
        )

    if status.result is None:
        return await _record_failure_by_id(
            session_factory=session_factory,
            generation_id=gen_id,
            channel=channel,
            event_bus=event_bus,
            error_code=INTERNAL,
            error_message="provider succeeded without result",
            raw=None,
        )
    return await _finish_with_result_by_id(
        session_factory=session_factory,
        generation_id=gen_id,
        channel=channel,
        event_bus=event_bus,
        storage=storage,
        result=status.result,
        arq_pool=arq_pool,
    )


async def _enqueue_next_poll(
    arq_pool: Any,
    settings: Any,
    generation_id: uuid.UUID,
    attempt: int,
) -> None:
    delay = min(
        settings.video_poll_initial_delay_seconds * (2 ** (attempt - 1)),
        settings.video_poll_max_delay_seconds,
    )
    # job_id 按 (generation, attempt) 去重:同跳被重复 enqueue(双链同 attempt)
    # 时 arq 拒绝。attempt 必须进 id —— arq 在 job_key **或** result_key 存在时
    # 都拒绝(arq/connections.py enqueue_job),job_key 直到 finish_job 才删、
    # result 按 keep_result 保留 1h;不带 attempt 的静态 id 会让链内自调度被
    # 自己未完成的 job_key / 上一跳的 result 拒绝,轮询链第一跳后即死。
    await arq_pool.enqueue_job(
        "poll_generation",
        str(generation_id),
        attempt + 1,
        _defer_by=timedelta(seconds=delay),
        _job_id=f"poll:{generation_id}:{attempt + 1}",
    )


_WAKE_ON: frozenset[str] = frozenset({"succeeded", "partial", "failed"})


async def _wake_canvas(ctx: dict[str, Any], generation_id: str, result: dict[str, str]) -> None:
    """生成走到终态后唤醒画布（spec §7.7）；失败只记日志，兜底扫描会接上。"""
    if result.get("status") not in _WAKE_ON:
        return
    pool = ctx.get("arq_pool")
    if pool is None:
        return
    try:
        await wake_after_generation(
            session_factory=ctx["session_factory"],
            arq_pool=pool,
            generation_id=uuid.UUID(str(generation_id)),
        )
    except Exception as exc:
        log.warning(
            "canvas_wake_failed generation_id=%s err_type=%s err=%s",
            generation_id,
            type(exc).__name__,
            exc,
        )


async def run_generation(ctx: dict[str, Any], generation_id: str) -> dict[str, str]:
    """跑一次 generation：取 generation → 调 provider → 同步落库 / 异步入轮询；终态后唤醒画布。"""
    result = await _run_generation(ctx, generation_id)
    await _wake_canvas(ctx, generation_id, result)
    return result


async def poll_generation(ctx: dict[str, Any], generation_id: str, attempt: int) -> dict[str, str]:
    """异步 generation 轮询。幂等 + 超时 + 退避自调度；终态后唤醒画布。"""
    result = await _poll_generation(ctx, generation_id, attempt)
    await _wake_canvas(ctx, generation_id, result)
    return result
