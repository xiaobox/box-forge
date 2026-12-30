"""Asset persistence helpers — 上传 + 落库 + 缩略图。被 generation 模块的 finish 路径调用。

依赖方向:persist → notify (用 _publish_user_notification)。
不被 notify / thumbnails / cleanup 调用。
"""

from __future__ import annotations

import asyncio
import base64
import io
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import (
    DBAPIError,
    OperationalError,
    PendingRollbackError,
    SQLAlchemyError,
)
from sqlalchemy.exc import (
    InterfaceError as SQLAlchemyInterfaceError,
)

from app.core.input_assets import NIL_ASSET_ID
from app.core.upload_limits import DEFAULT_IMAGE_INPUT_MIME_TYPES, MAX_IMAGE_UPLOAD_BYTES
from app.infra import thumbnails
from app.infra.object_storage import ObjectTooLargeError
from app.models import Asset, Generation
from app.observability.events import Event
from app.providers.base import (
    InputAsset,
    ProviderResult,
    ProviderResultAsset,
)
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud.hailuo import (
    H3_IMAGE_MODEL_IDS,
    validate_h3_image_storage_key_extension,
)
from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_IDS
from app.providers.ucloud.vidu import (
    vidu_start_end_dimensions_compatible,
    vidu_start_end_mismatch_message,
)
from app.services.asset_service import DEFAULT_URL_TTL_SECONDS
from app.services.provider_response_cleanup import (
    retain_instruction_diagnostic,
    sanitize_provider_response,
)
from app.services.reference_image_metadata import ImageMetadataError, probe_qwen_image_metadata
from app.services.text_assets import build_text_asset_metadata
from app.settings import get_settings

# 用 façade `_jobs._log` 而非顶层 alias —— 详见 __init__.py / backfill.py 同段注释。
from app.workers import jobs as _jobs

from .notify import (
    _publish_user_notification,
    _send_generation_failed_alert,
    claim_terminal_transition,
)

_PERSIST_ASSET_MAX_ATTEMPTS = 3
_PERSIST_ASSET_RETRY_DELAYS_SECONDS = (15.0, 60.0)
# 派生图(thumb/card)恒带的长缓存头——immutable 内容寻址(key 按 asset id 派生,
# 内容不会原地变化),对 presign/代理模式同样无害,直链模式下让浏览器/CDN 真正长缓存。
_DERIVED_ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable"
# Keep a single upstream-output download below arq's 15 min job timeout even
# when the remote object server accepts the connection and then stalls.
_PERSIST_DOWNLOAD_READ_TIMEOUT_SECONDS = 45.0
_PERSIST_DOWNLOAD_RETRIES = 1
_RETRYABLE_PERSIST_EXCEPTIONS = (
    httpx.ConnectTimeout,
    httpx.ReadTimeout,
    httpx.ConnectError,
    httpx.ReadError,
    httpx.RemoteProtocolError,
    TimeoutError,
)
_RETRYABLE_DB_ERROR_MARKERS = (
    "connection is closed",
    "connection was closed",
    "database system is in recovery mode",
    "cannotconnectnowerror",
    "connectiondoesnotexisterror",
    "infailedsqltransactionerror",
)
# TTS provider 输出的三种 mime（qwen/IndexTTS 恒 wav；minimax 按 params.format）；
# 未知 mime 兜底 wav（同 ucloud_speech.sniff_audio_mime 的兜底口径）。
_AUDIO_EXTENSIONS = {"audio/wav": "wav", "audio/mpeg": "mp3", "audio/flac": "flac"}


def _format_mb(size_bytes: int) -> str:
    return f"{size_bytes / 1024 / 1024:.2f}MB"


def _format_mime_types(mime_types: tuple[str, ...]) -> str:
    labels = {
        "image/jpeg": "JPG/JPEG",
        "image/png": "PNG",
        "image/webp": "WebP",
        "image/bmp": "BMP",
    }
    return ", ".join(labels.get(m, m) for m in mime_types)


def _parse_size_param(value: Any) -> tuple[int, int] | None:
    if not isinstance(value, str):
        return None
    normalized = value.lower().replace("×", "x").strip()
    parts = normalized.split("x")
    if len(parts) != 2:
        return None
    try:
        width = int(parts[0])
        height = int(parts[1])
    except ValueError:
        return None
    if width <= 0 or height <= 0:
        return None
    return width, height


def _validate_sora2_i2v_reference_size(
    *, gen: Generation, position: int, dimensions: tuple[int, int] | None
) -> None:
    if gen.model_id != "OpenAI/Sora2-I2V" or position != 0:
        return
    if dimensions is None:
        return
    expected = _parse_size_param(gen.params.get("size")) or (720, 1280)
    if dimensions == expected:
        return
    raise ProviderError(
        INVALID_REQUEST,
        (
            "Sora 2 reference image dimensions must exactly match the requested size; "
            f"expected {expected[0]}x{expected[1]}px, got {dimensions[0]}x{dimensions[1]}px"
        ),
    )


def _image_slots_by_position(model_id: str) -> dict[int, Any]:
    """Map flattened input_asset_ids positions to model image slots."""
    from app.providers.ucloud_models import get_by_logical_id

    entry = get_by_logical_id(model_id)
    if entry is None:
        return {}
    out: dict[int, Any] = {}
    pos = 0
    for slot in entry.image_input_slots:
        cap = max(1, slot.max_count)
        for idx in range(pos, pos + cap):
            out[idx] = slot
        pos += cap
    return out


def _probe_image_dimensions(raw_bytes: bytes) -> tuple[int, int] | None:
    if not raw_bytes:
        return None
    try:
        from PIL import Image

        with Image.open(io.BytesIO(raw_bytes)) as img:
            width, height = img.size
            return int(width), int(height)
    except Exception:
        return None


def _input_asset_size_bytes(asset: Asset, input_asset: InputAsset | None) -> int:
    if input_asset is not None:
        return len(input_asset.raw_bytes)
    return int(asset.size_bytes)


def _resolve_asset_dimensions(
    asset: Asset,
    input_asset: InputAsset | None,
) -> tuple[int, int] | None:
    if input_asset is not None:
        return _probe_image_dimensions(input_asset.raw_bytes)
    if asset.width and asset.height:
        return int(asset.width), int(asset.height)
    return None


def _slot_needs_dimensions(slot: Any) -> bool:
    return any(
        getattr(slot, name, None) is not None
        for name in (
            "min_width",
            "min_height",
            "max_width",
            "max_height",
            "min_aspect_ratio",
            "max_aspect_ratio",
        )
    )


def _requires_readable_dimensions(model_id: str, slot: Any) -> bool:
    return (
        _slot_needs_dimensions(slot)
        or model_id == "Vidu/StartEnd2Video"
        or model_id == "OpenAI/Sora2-I2V"
    )


def _validate_input_asset_constraints_for_slot(
    *,
    model_id: str,
    position: int,
    asset: Asset,
    slots_by_position: dict[int, Any],
    input_asset: InputAsset | None = None,
) -> tuple[int, int] | None:
    slot = slots_by_position.get(position)
    if slot is None:
        return None
    label = getattr(slot, "label", "input image")
    if model_id in H3_IMAGE_MODEL_IDS:
        try:
            validate_h3_image_storage_key_extension(asset.storage_key)
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc
    allowed_mime_types = tuple(
        getattr(slot, "allowed_mime_types", ()) or DEFAULT_IMAGE_INPUT_MIME_TYPES
    )
    actual_mime = (
        input_asset.mime_type
        if model_id in QWEN_IMAGE_3_IDS and input_asset is not None
        else asset.mime_type
    )
    if allowed_mime_types and actual_mime not in allowed_mime_types:
        raise ProviderError(
            INVALID_REQUEST,
            (
                f"{label} image mime type {asset.mime_type} is not supported for model "
                f"{model_id}; allowed image formats: {_format_mime_types(allowed_mime_types)}"
            ),
        )
    max_bytes = getattr(slot, "max_bytes", None) or MAX_IMAGE_UPLOAD_BYTES
    size_bytes = _input_asset_size_bytes(asset, input_asset)
    if size_bytes <= 0:
        raise ProviderError(
            INVALID_REQUEST,
            f"{label} image file is empty for model {model_id}; please upload it again",
        )
    if size_bytes <= max_bytes:
        dimensions = _resolve_asset_dimensions(asset, input_asset)
        if dimensions is None:
            if input_asset is not None and _requires_readable_dimensions(model_id, slot):
                raise ProviderError(
                    INVALID_REQUEST,
                    (
                        f"{label} image dimensions could not be read for model {model_id}; "
                        "please export a valid image and upload it again"
                    ),
                )
            return None
        width, height = dimensions
        min_width = getattr(slot, "min_width", None)
        min_height = getattr(slot, "min_height", None)
        max_width = getattr(slot, "max_width", None)
        max_height = getattr(slot, "max_height", None)
        if (min_width is not None and width < min_width) or (
            min_height is not None and height < min_height
        ):
            raise ProviderError(
                INVALID_REQUEST,
                (
                    f"{label} image dimensions {width}x{height} are too small for "
                    f"model {model_id}; minimum is {min_width or 1}x{min_height or 1}px"
                ),
            )
        if (max_width is not None and width > max_width) or (
            max_height is not None and height > max_height
        ):
            raise ProviderError(
                INVALID_REQUEST,
                (
                    f"{label} image dimensions {width}x{height} are too large for "
                    f"model {model_id}; maximum is {max_width or 'unlimited'}x"
                    f"{max_height or 'unlimited'}px"
                ),
            )
        min_aspect_ratio = getattr(slot, "min_aspect_ratio", None)
        max_aspect_ratio = getattr(slot, "max_aspect_ratio", None)
        if height > 0 and (min_aspect_ratio is not None or max_aspect_ratio is not None):
            aspect_ratio = width / height
            if (min_aspect_ratio is not None and aspect_ratio < min_aspect_ratio) or (
                max_aspect_ratio is not None and aspect_ratio > max_aspect_ratio
            ):
                raise ProviderError(
                    INVALID_REQUEST,
                    (
                        f"{label} image aspect ratio {aspect_ratio:.3f} is outside the "
                        f"allowed range for model {model_id}; expected between "
                        f"{min_aspect_ratio or 0:.3f} and {max_aspect_ratio or 'unlimited'}"
                    ),
                )
        return dimensions
    raise ProviderError(
        INVALID_REQUEST,
        (
            f"{label} image file size ({_format_mb(size_bytes)}) exceeds the "
            f"maximum allowed size of {_format_mb(max_bytes)} for model {model_id}; "
            "please compress or resize the image and upload it again"
        ),
    )


def _validate_cross_slot_image_constraints(
    *, model_id: str, dimensions_by_position: dict[int, tuple[int, int]]
) -> None:
    if model_id != "Vidu/StartEnd2Video":
        return
    first = dimensions_by_position.get(0)
    tail = dimensions_by_position.get(1)
    if first is None or tail is None:
        return
    if not vidu_start_end_dimensions_compatible(first, tail):
        raise ProviderError(INVALID_REQUEST, vidu_start_end_mismatch_message(first, tail))


async def _finish_with_result(
    session: Any,
    gen: Generation,
    channel: str,
    event_bus: Any,
    storage: Any,
    result: ProviderResult,
    *,
    arq_pool: Any | None = None,
) -> dict[str, str]:
    """ProviderResult 上传 + INSERT assets + UPDATE 终态 + publish events.

    Partial-tolerant：单 asset upload 失败 catch + continue，不影响其他 asset.
    终态：
      - 全成功 → 'succeeded'
      - 部分成功 → 'partial' + error_code='some_assets_persist_failed'
      - 全失败 → 'failed' + error_code='all_assets_persist_failed'

    参考 spec §4.2。
    """
    total = len(result.assets)
    gen_id = gen.id
    # A per-asset DB error can roll back and expire the ORM instance. Preserve
    # the diagnostic before persisting assets, just like the generation ID.
    previous_provider_response = gen.provider_response
    expected_n_raw = (gen.params or {}).get("n", 1) if isinstance(gen.params, dict) else 1
    new_asset_ids: list[uuid.UUID] = []
    failed_idxs: list[int] = []
    persist_errors: dict[str, dict[str, str]] = {}

    for idx, asset_data in enumerate(result.assets):
        try:
            asset_id = await _persist_generated_asset_with_retries(
                session=session,
                storage=storage,
                event_bus=event_bus,
                channel=channel,
                gen=gen,
                asset_data=asset_data,
                idx=idx,
                total=total,
            )
            new_asset_ids.append(asset_id)
        except Exception as e:
            if _needs_session_rollback(e):
                await _rollback_session_after_error(
                    session,
                    generation_id=gen_id,
                    asset_idx=idx,
                    error=e,
                    phase="asset_persist_failed",
                )
            _jobs._log.warning(
                "asset_persist_failed",
                generation_id=str(gen_id),
                asset_idx=idx,
                error_type=type(e).__name__,
                error=str(e)[:512],
            )
            persist_errors[str(idx)] = {
                "error_type": type(e).__name__,
                "error_repr": repr(e)[:1024],
            }
            failed_idxs.append(idx)
            continue

    # expected_n vs actual_n:上游可能忽略 body.n 只返 < n 张
    # (实证 case: 2026-05-26 flux-kontext-max 用户请求 n=4 上游永远只返 data[0] 一张)。
    # 把 short-return 判成 partial 而非 succeeded,前端 ResultGrid 的 status 路径能正确
    # 显示部分成功 + 多余 slot 走 FailedTile 而非永远 ForgeAuroraTile 转圈。
    try:
        expected_n = int(expected_n_raw)
    except (TypeError, ValueError):
        expected_n = 1
    short_return = expected_n > 1 and len(new_asset_ids) < expected_n and not failed_idxs

    # 决定终态——先算到局部变量,经守卫 UPDATE 写入。守卫执行前不能改 gen 的
    # ORM 属性:session.execute 的 autoflush 会把无守卫的脏属性先写进 DB,绕过守卫。
    if not new_asset_ids:
        status_value = "failed"
        error_code: str | None = "all_assets_persist_failed"
        error_message: str | None = f"all {total} assets failed to persist"
    elif failed_idxs:
        status_value = "partial"
        error_code = "some_assets_persist_failed"
        error_message = f"{len(failed_idxs)}/{total} assets failed at idx {failed_idxs}"
    elif short_return:
        status_value = "partial"
        error_code = "upstream_short_return"
        error_message = (
            f"requested n={expected_n} but upstream returned {len(new_asset_ids)} "
            f"asset(s); this model may not support n>1 despite documentation"
        )
    else:
        status_value = "succeeded"
        error_code = None
        error_message = None

    result.raw_response = retain_instruction_diagnostic(
        previous_provider_response, result.raw_response
    )
    # 把 per-asset 异常合并进 raw_response,DB 一查即可诊断(2026-05-23 B fix);
    # raw_response 是 dict 字面量、保留原字段,只新增 _persist_errors。
    if persist_errors:
        merged = (
            sanitize_provider_response(result.raw_response)
            if isinstance(result.raw_response, dict)
            else {}
        )
        merged["_persist_errors"] = persist_errors
        provider_response = merged
    else:
        provider_response = sanitize_provider_response(result.raw_response)
    # 终态守卫(同 notify._record_failure):arq 重投双链时只允许先到者完成,
    # 后到者放弃 done/通知/告警等全部副作用。已 upsert 的 asset 行幂等无害。
    if not await claim_terminal_transition(
        session,
        gen,
        gen_id=gen_id,
        values={
            "status": status_value,
            "error_code": error_code,
            "error_message": error_message,
            "output_asset_ids": new_asset_ids,
            "provider_response": provider_response,
            "completed_at": datetime.now(UTC),
        },
        skip_log_event="generation_finish_skipped_already_terminal",
        skip_log_fields={"attempted_status": status_value},
    ):
        return {"status": "skip"}

    state = gen.status
    await event_bus.publish(channel, Event(type="done", payload={"state": state}))

    if new_asset_ids and state == "succeeded":
        first_thumb_key = await _resolve_first_thumbnail_key(session, new_asset_ids)
        await _publish_user_notification(
            event_bus,
            gen,
            status="succeeded",
            asset_ids=new_asset_ids,
            first_thumbnail_key=first_thumb_key,
            error_code=None,
            error_message=None,
        )
        # 智能标签(spec 2026-09-01):best-effort 打标,失败/关闭都不影响本次
        # generation 的终态 —— arq_pool 为 None(部分测试/调用路径未接线)时静默跳过。
        # enqueue 本身也是 best-effort:Redis 瞬断等异常吞掉并 log,不能冒成
        # job failure(触发 arq 重试会撞终态守卫短路,打标入队就此永久丢失)。
        # 文本作品不打标（text spec §4.2）；画布作品不打标（K-8）。
        if (
            arq_pool is not None
            and get_settings().auto_tag_active
            and gen.kind != "text_generation"
            and gen.canvas_node_run_id is None
        ):
            try:
                for aid in new_asset_ids:
                    await arq_pool.enqueue_job("auto_tag_asset", str(aid), _job_id=f"autotag:{aid}")
            except Exception as exc:
                _jobs._log.warning(
                    "auto_tag_enqueue_failed",
                    generation_id=str(gen_id),
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
    elif state == "failed":
        # 全败(all_assets_persist_failed)对用户就是一次彻底失败:与 _record_failure
        # 对齐,发铃铛通知 + Feishu 告警。此前两者都漏发,error_alerts 专门写的
        # persist 失败等级映射一直是不可达死分支。partial 维持 spec §1.5 不通知。
        await _publish_user_notification(
            event_bus,
            gen,
            status="failed",
            asset_ids=[],
            first_thumbnail_key=None,
            error_code=gen.error_code,
            error_message=gen.error_message,
        )
        await _send_generation_failed_alert(
            session,
            gen,
            error_code=gen.error_code or "all_assets_persist_failed",
            error_message=gen.error_message or "",
        )

    return {"status": state}


async def _persist_generated_asset_with_retries(
    *,
    session: Any,
    storage: Any,
    event_bus: Any,
    channel: str,
    gen: Generation,
    asset_data: ProviderResultAsset,
    idx: int,
    total: int,
) -> uuid.UUID:
    last_exc: Exception | None = None
    generation_id = gen.id
    owner_user_id = gen.user_id
    for attempt in range(1, _PERSIST_ASSET_MAX_ATTEMPTS + 1):
        try:
            return await _persist_generated_asset(
                session=session,
                storage=storage,
                event_bus=event_bus,
                channel=channel,
                gen=gen,
                generation_id=generation_id,
                owner_user_id=owner_user_id,
                asset_data=asset_data,
                idx=idx,
                total=total,
            )
        except Exception as exc:
            last_exc = exc
            if _needs_session_rollback(exc):
                await _rollback_session_after_error(
                    session,
                    generation_id=generation_id,
                    asset_idx=idx,
                    error=exc,
                    phase="asset_persist_retry",
                )
            if not _is_retryable_persist_error(exc) or attempt == _PERSIST_ASSET_MAX_ATTEMPTS:
                break
            delay = _PERSIST_ASSET_RETRY_DELAYS_SECONDS[
                min(attempt - 1, len(_PERSIST_ASSET_RETRY_DELAYS_SECONDS) - 1)
            ]
            _jobs._log.warning(
                "asset_persist_retrying",
                generation_id=str(generation_id),
                asset_idx=idx,
                attempt=attempt,
                next_delay_seconds=delay,
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
            await event_bus.publish(
                channel,
                Event(
                    type="status",
                    payload={
                        "state": "running",
                        "progress": None,
                        "error_code": "asset_persist_retrying",
                        "error_message": "模型已返回，正在重试保存到作品库",
                    },
                ),
            )
            await asyncio.sleep(delay)

    assert last_exc is not None
    raise last_exc


def _is_retryable_persist_error(exc: Exception) -> bool:
    if isinstance(exc, _RETRYABLE_PERSIST_EXCEPTIONS):
        return True
    if isinstance(exc, SQLAlchemyInterfaceError | OperationalError | PendingRollbackError):
        return True
    if isinstance(exc, DBAPIError):
        if exc.connection_invalidated:
            return True
        return _has_retryable_db_marker(exc)
    return _has_retryable_db_marker(exc)


def _has_retryable_db_marker(exc: Exception) -> bool:
    haystack = f"{type(exc).__name__}: {exc}".lower()
    return any(marker in haystack for marker in _RETRYABLE_DB_ERROR_MARKERS)


def _needs_session_rollback(exc: Exception) -> bool:
    return isinstance(exc, SQLAlchemyError | PendingRollbackError) or _has_retryable_db_marker(exc)


async def _rollback_session_after_error(
    session: Any,
    *,
    generation_id: uuid.UUID,
    asset_idx: int,
    error: Exception,
    phase: str,
) -> None:
    try:
        await session.rollback()
    except Exception as rollback_error:
        _jobs._log.warning(
            "asset_persist_rollback_failed",
            generation_id=str(generation_id),
            asset_idx=asset_idx,
            phase=phase,
            original_error_type=type(error).__name__,
            rollback_error_type=type(rollback_error).__name__,
            rollback_error=str(rollback_error)[:512],
        )


async def _upsert_asset_row(
    session: Any,
    *,
    owner_user_id: uuid.UUID,
    kind: str,
    mime_type: str,
    size_bytes: int,
    width: int | None,
    height: int | None,
    duration_seconds: float | None,
    storage_key: str,
    source: str,
    generation_id: uuid.UUID | None,
    extra_metadata: dict[str, Any] | None = None,
    project_id: uuid.UUID | None = None,
    creator_primary_team_id: uuid.UUID | None = None,
    creator_secondary_team_id: uuid.UUID | None = None,
) -> uuid.UUID:
    """INSERT asset；UNIQUE(storage_key) 冲突时 SELECT 已有 row id（幂等）.

    用于 worker upload-first 后持久化 row：worker 被 kill 后整 job 重跑时，
    第二次 INSERT 触发 ON CONFLICT DO NOTHING，本函数 SELECT 已有 row 返其 id。
    参考 接口约定 §4.1。
    """
    stmt = (
        pg_insert(Asset)
        .values(
            owner_user_id=owner_user_id,
            kind=kind,
            mime_type=mime_type,
            size_bytes=size_bytes,
            width=width,
            height=height,
            duration_seconds=duration_seconds,
            storage_key=storage_key,
            source=source,
            generation_id=generation_id,
            extra_metadata=extra_metadata or {},
            project_id=project_id,
            creator_primary_team_id=creator_primary_team_id,
            creator_secondary_team_id=creator_secondary_team_id,
        )
        .on_conflict_do_nothing(index_elements=["storage_key"])
        .returning(Asset.id)
    )
    result = await session.execute(stmt)
    new_id = result.scalar_one_or_none()
    if new_id is not None:
        await session.commit()
        return new_id  # type: ignore[no-any-return]

    # ON CONFLICT skip：先 rollback 清 session state，再 SELECT 已有 row
    await session.rollback()
    existing = await session.execute(
        select(Asset.id).where(Asset.storage_key == storage_key, Asset.deleted_at.is_(None))
    )
    asset_id = existing.scalar_one_or_none()
    if asset_id is None:
        # 罕见但可能：UNIQUE 包含软删 row。同 storage_key 找不到 active row
        # = 撞到了一个软删的 row。生产实际几乎不触发（同 gen retry 时 asset 不
        # 可能被用户软删），但 fail-fast 比 silent bug 好。
        raise RuntimeError(
            f"upsert collision with soft-deleted asset (storage_key={storage_key}); "
            "this should not happen in production—indicates worker retried after user deleted"
        )
    return asset_id  # type: ignore[no-any-return]


async def _persist_asset_derivative(
    *,
    session: Any,
    storage: Any,
    asset_id: uuid.UUID,
    storage_key: str,
    gen_id: uuid.UUID,
    idx: int,
    data: bytes,
    is_video: bool,
    image_fn: Callable[[bytes], bytes],
    video_fn: Callable[[bytes], bytes],
    key_suffix: str,
    content_type: str,
    column: str,
    label: str,
    media_derived_public_read: bool = False,
) -> None:
    """生成单个派生物(thumb / card)落盘 + UPDATE,best-effort 不阻塞 generation。

    thumb 与 card 共用同一套:off-thread 生成 → put → UPDATE <column> → commit;
    任一失败仅 warn,且不影响已写入的另一派生(各自独立调用)。错误/回滚处理是为
    某次 asyncpg 连接泄漏事故固化的载重路径,两派生共享同一成熟实现。`label` 决定
    结构化日志事件名(thumbnail / card_preview),与 loki 查询对齐。

    image_fn / video_fn 在调用方求值传入,测试 patch `thumbnails.*` 时拿到 mock。

    派生图恒带 `cache_control`(immutable,长缓存对 presign/代理模式也无害);
    `acl="public-read"` 仅 `media_derived_public_read=True` 时下发——原图(见
    `_persist_generated_asset` 的另一处 put_object_bytes)保持私有,不受此参数影响。
    """
    gen_event = f"{label}_generation_failed"
    persist_event = f"{label}_persist_failed"
    try:
        gen_fn = video_fn if is_video else image_fn
        blob = await asyncio.to_thread(gen_fn, data)
        key = f"{storage_key.rsplit('.', 1)[0]}{key_suffix}"
        await storage.put_object_bytes(
            key=key,
            data=blob,
            content_type=content_type,
            cache_control=_DERIVED_ASSET_CACHE_CONTROL,
            acl="public-read" if media_derived_public_read else None,
        )
        await session.execute(update(Asset).where(Asset.id == asset_id).values(**{column: key}))
        await session.commit()
    except (ValueError, RuntimeError, TimeoutError) as exc:
        _jobs._log.warning(
            gen_event,
            asset_id=str(asset_id),
            storage_key=storage_key,
            error_type=type(exc).__name__,
            error=str(exc)[:512],
        )
    except Exception as exc:
        if _needs_session_rollback(exc):
            await _rollback_session_after_error(
                session,
                generation_id=gen_id,
                asset_idx=idx,
                error=exc,
                phase=persist_event,
            )
        _jobs._log.warning(
            persist_event,
            asset_id=str(asset_id),
            storage_key=storage_key,
            error_type=type(exc).__name__,
            error=str(exc)[:512],
        )


async def _persist_generated_asset(
    *,
    session: Any,
    storage: Any,
    event_bus: Any,
    channel: str,
    gen: Generation,
    asset_data: ProviderResultAsset,
    idx: int,
    total: int,
    generation_id: uuid.UUID | None = None,
    owner_user_id: uuid.UUID | None = None,
) -> uuid.UUID:
    """单条 ProviderResultAsset → upload + INSERT row (ON CONFLICT 幂等) + publish.

    顺序：upload-first（spec §4.1）。upload 失败抛 ProviderError 上层处理。
    INSERT 用 _upsert_asset_row 幂等；二次调用同 storage_key 返已有 row id
    （worker 重启后整 job 重跑安全）。

    INSERT 之后做 best-effort thumbnail 生成 + 落盘 + UPDATE thumbnail_storage_key,
    失败仅 warn 不阻塞 generation publish（Task 3 thumbnail-acceleration spec）。

    返回新建（或已有）asset 的 id，调用方按顺序汇总到 generation.output_asset_ids。
    """
    is_text = asset_data.mime_type.startswith("text/")
    is_video = asset_data.mime_type.startswith("video/")
    is_audio = asset_data.mime_type.startswith("audio/")
    if isinstance(asset_data.bytes_or_url, bytes):
        data = asset_data.bytes_or_url
    else:
        data = await _jobs.download_url_to_bytes(
            asset_data.bytes_or_url,
            timeout=_PERSIST_DOWNLOAD_READ_TIMEOUT_SECONDS,
            retries=_PERSIST_DOWNLOAD_RETRIES,
        )

    gen_id = generation_id or gen.id
    user_id = owner_user_id or gen.user_id
    if is_text:
        ext = "md"
    elif is_video:
        ext = "mp4"
    elif is_audio:
        ext = _AUDIO_EXTENSIONS.get(asset_data.mime_type, "wav")
    else:
        ext = "png"
    storage_key = f"outputs/{gen_id}/{idx}.{ext}"

    # ① 先 upload：外部副作用先做。失败抛异常，DB 没动过 → 不产 orphan
    await storage.put_object_bytes(key=storage_key, data=data, content_type=asset_data.mime_type)

    width = asset_data.width
    height = asset_data.height
    if not is_video and not is_audio and not is_text and (width is None or height is None):
        probed = _probe_image_dimensions(data)
        if probed is not None:
            width, height = probed

    # 音频无视觉帧，宽高天然缺失；duration 是唯一有意义的维度。TTS provider 通常
    # 已经算好（minimax t2a_v2 用 extra_info.audio_length），缺失时 best-effort
    # ffprobe 补一次——失败只 warn，不阻塞落库（同 thumb/card 的容错哲学）。
    # 视频侧任一核心字段缺失时，用一次 combined ffprobe 同时补尺寸、时长与 fps。
    # 这份结果带版本标记，后续 Kling-O3 worker 可直接识别为 durable-object truth，
    # 避免为了同一份 generated asset 重复下载和探测。
    duration_seconds = asset_data.duration_seconds
    extra_metadata: dict[str, Any] = {}
    if is_text:
        extra_metadata = build_text_asset_metadata(data, asset_data.extra_metadata)
    if duration_seconds is None and is_audio:
        try:
            duration_seconds = await asyncio.to_thread(
                thumbnails.probe_audio_duration_seconds, data
            )
        except Exception as exc:
            _jobs._log.warning(
                "audio_duration_probe_failed",
                generation_id=str(gen_id),
                asset_idx=idx,
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
            duration_seconds = None
    elif is_video and (width is None or height is None or duration_seconds is None):
        try:
            video_metadata = await asyncio.to_thread(thumbnails.probe_video_metadata, data)
        except Exception as exc:
            _jobs._log.warning(
                "video_metadata_probe_failed",
                generation_id=str(gen_id),
                asset_idx=idx,
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
        else:
            if video_metadata.width is not None:
                width = video_metadata.width
            if video_metadata.height is not None:
                height = video_metadata.height
            if video_metadata.duration_seconds is not None:
                duration_seconds = video_metadata.duration_seconds
            if video_metadata.frame_rate is not None:
                extra_metadata["video_fps"] = video_metadata.frame_rate
            if all(
                value is not None
                for value in (
                    video_metadata.width,
                    video_metadata.height,
                    video_metadata.duration_seconds,
                    video_metadata.frame_rate,
                )
            ):
                extra_metadata[thumbnails.VIDEO_METADATA_PROBE_VERSION_KEY] = (
                    thumbnails.VIDEO_METADATA_PROBE_VERSION
                )

    # ② INSERT row，幂等：ON CONFLICT skip 时返已有 row id
    asset_id = await _upsert_asset_row(
        session,
        owner_user_id=user_id,
        kind="text" if is_text else "video" if is_video else "audio" if is_audio else "image",
        mime_type=asset_data.mime_type,
        size_bytes=len(data),
        width=width,
        height=height,
        duration_seconds=duration_seconds,
        storage_key=storage_key,
        source="generated",
        generation_id=gen_id,
        extra_metadata=extra_metadata,
        project_id=gen.project_id,
        creator_primary_team_id=gen.creator_primary_team_id,
        creator_secondary_team_id=gen.creator_secondary_team_id,
    )

    # 文本与音频没有视觉帧，跳过派生。②.5 best-effort 派生物 thumb + card —— 各自独立
    # best-effort 调用(落盘/回滚两条 path 不合并,历史设计决策:见 _persist_asset_derivative
    # 文档串),任一失败不阻塞 generation。视频路径此前 thumb/card 各自独立跑一次 ffmpeg
    # 抽帧(同一 mp4 写两次 tempfile + demux 两次),现在共享同一次 ffmpeg 抽帧结果(perf overhaul
    # 2026-07-07 spec §5.1-5,省一半 ffmpeg CPU)。抽帧本身失败会同时影响 thumb+card
    # ——与旧行为"两次独立抽帧都会失败"语义等价;但抽帧成功后 thumb 的 PIL 缩放与
    # card 的 webp 转换各自独立求值(仍分别落在下面两次 _persist_asset_derivative
    # 各自的 try/except 里),一方编码失败不牵连另一方已经算好的产物。
    if not is_audio and not is_text:
        media_derived_public_read = get_settings().media_derived_public_read
        if is_video:
            video_frame_error: ValueError | RuntimeError | TimeoutError | None = None
            video_frame_jpeg: bytes | None = None
            try:
                video_frame_jpeg = await asyncio.to_thread(
                    thumbnails.extract_video_first_frame_jpeg, data, thumbnails.CARD_MAX_DIM
                )
            except (ValueError, RuntimeError, TimeoutError) as exc:
                video_frame_error = exc

            def _video_thumb_fn(_data: bytes) -> bytes:
                if video_frame_error is not None:
                    raise video_frame_error
                assert video_frame_jpeg is not None
                return thumbnails.resize_image_to_jpeg(video_frame_jpeg, max_dim=400)

            def _video_card_fn(_data: bytes) -> bytes:
                if video_frame_error is not None:
                    raise video_frame_error
                assert video_frame_jpeg is not None
                return thumbnails.resize_image_to_webp(
                    video_frame_jpeg,
                    max_dim=thumbnails.CARD_MAX_DIM,
                    quality=thumbnails.CARD_VIDEO_FRAME_QUALITY,
                )

            thumb_video_fn: Callable[[bytes], bytes] = _video_thumb_fn
            card_video_fn: Callable[[bytes], bytes] = _video_card_fn
        else:
            thumb_video_fn = thumbnails.extract_video_first_frame_jpeg
            card_video_fn = thumbnails.extract_video_first_frame_webp

        await _persist_asset_derivative(
            session=session,
            storage=storage,
            asset_id=asset_id,
            storage_key=storage_key,
            gen_id=gen_id,
            idx=idx,
            data=data,
            is_video=is_video,
            image_fn=thumbnails.resize_image_to_jpeg,
            video_fn=thumb_video_fn,
            key_suffix=".thumb.jpg",
            content_type="image/jpeg",
            column="thumbnail_storage_key",
            label="thumbnail",
            media_derived_public_read=media_derived_public_read,
        )
        await _persist_asset_derivative(
            session=session,
            storage=storage,
            asset_id=asset_id,
            storage_key=storage_key,
            gen_id=gen_id,
            idx=idx,
            data=data,
            is_video=is_video,
            image_fn=thumbnails.resize_image_to_webp,
            video_fn=card_video_fn,
            key_suffix=".card.webp",
            content_type="image/webp",
            column="card_preview_storage_key",
            label="card_preview",
            media_derived_public_read=media_derived_public_read,
        )

    # ③ publish SSE
    await event_bus.publish(
        channel,
        Event(
            type="asset_added",
            payload={"asset_id": str(asset_id), "index": idx, "total": total},
        ),
    )
    return asset_id


async def _resolve_first_thumbnail_key(session: Any, asset_ids: list[uuid.UUID]) -> str | None:
    """通知首图 thumbnail key：优先 thumbnail_storage_key，回退原 storage_key。

    asset_ids 为空 / row 缺失时返 None；调用方接受 None。
    """
    if not asset_ids:
        return None
    first_asset = (
        await session.execute(select(Asset).where(Asset.id == asset_ids[0]))
    ).scalar_one_or_none()
    if first_asset is None:
        return None
    key: str | None = first_asset.thumbnail_storage_key or first_asset.storage_key
    return key


async def _build_input_assets(
    session: Any,
    storage: Any,
    gen: Generation,
) -> list[InputAsset]:
    """按 generation.input_asset_ids 装配 InputAsset。

    - text_to_image kind 走 inline base64：从 bucket 读 bytes、转 data URL，
      让上游 API 直接消费 bytes，不依赖公网 URL（dev 期 MinIO 本来也不公网）。
    - image_to_video / text_to_video kind 仍走 presigned URL：视频上游
      submit task 模式期望 URL，文件大 base64 也太肥。
    - 都返一个 presigned URL 备用（前端预览/下载等场景）。
    """
    if not gen.input_asset_ids:
        return []

    # nil UUID(全 0)是 frontend 用于「空槽占位」的 sentinel(spec 2026-05-26 §3.7
    # bug fix:多槽位 model 如 Kling-O3 用户跳过中间槽时,前端不能 filter Boolean
    # 压缩 — 否则 backend 按 pos 解析会错位,e.g. 用户填首帧+参考图但中间尾帧空,
    # 压缩后 [首帧,参考图] 被当 [首帧,尾帧]。前端保 null 占位 → 提交时 map 成 nil
    # UUID → backend 在 input_assets 列表对应位置返 placeholder InputAsset
    # (asset_id="" 表示空槽),builder 按 pos 访问时跳过 placeholder。
    nil_id = NIL_ASSET_ID
    real_ids = [uuid.UUID(str(a)) for a in gen.input_asset_ids if uuid.UUID(str(a)) != nil_id]

    rows = (
        (
            (
                await session.execute(
                    select(Asset).where(
                        Asset.id.in_(real_ids),
                        Asset.deleted_at.is_(None),
                    )
                )
            )
            .scalars()
            .all()
        )
        if real_ids
        else []
    )

    by_id = {str(a.id): a for a in rows}
    missing = [
        str(rid)
        for rid in gen.input_asset_ids
        if uuid.UUID(str(rid)) != nil_id and str(rid) not in by_id
    ]
    if missing:
        raise ProviderError(
            INVALID_REQUEST,
            f"input asset(s) not found or deleted: {', '.join(missing)}",
        )

    # 任何带 input_asset 的 kind 都顺手填 base64：
    # - t2i edit 模型走 data_url 内嵌（dev 期 MinIO 不公网时也能用）
    # - 视频 i2v 上游字段名各异（Veo 要 base64 object，Kling 要纯 base64 不带 data:，
    #   Wan / Hailuo / Vidu 要 URL）—— builder 自己挑用 raw_bytes 还是 data_url
    needs_inline = True  # gen.input_asset_ids 非空时一律填，省 builder 容错

    out: list[InputAsset] = []
    slots_by_position = _image_slots_by_position(gen.model_id)
    dimensions_by_position: dict[int, tuple[int, int]] = {}
    for pos, raw_id in enumerate(gen.input_asset_ids):
        if uuid.UUID(str(raw_id)) == nil_id:
            # 空槽 placeholder:asset_id="" + 全空字段,builder 应按 asset_id 是否空判跳
            out.append(InputAsset(asset_id="", presigned_url="", mime_type=""))
            continue
        asset = by_id[str(raw_id)]
        if gen.model_id not in QWEN_IMAGE_3_IDS:
            dimensions = _validate_input_asset_constraints_for_slot(
                model_id=gen.model_id,
                position=pos,
                asset=asset,
                slots_by_position=slots_by_position,
            )
            _validate_sora2_i2v_reference_size(gen=gen, position=pos, dimensions=dimensions)
        input_asset = await _build_one_input_asset(
            storage,
            asset,
            inline=needs_inline,
            qwen_image_3=gen.model_id in QWEN_IMAGE_3_IDS,
        )
        dimensions = _validate_input_asset_constraints_for_slot(
            model_id=gen.model_id,
            position=pos,
            asset=asset,
            slots_by_position=slots_by_position,
            input_asset=input_asset,
        )
        if dimensions is not None:
            dimensions_by_position[pos] = dimensions
        _validate_sora2_i2v_reference_size(gen=gen, position=pos, dimensions=dimensions)
        out.append(input_asset)
    _validate_cross_slot_image_constraints(
        model_id=gen.model_id,
        dimensions_by_position=dimensions_by_position,
    )
    return out


async def _build_one_input_asset(
    storage: Any, asset: Asset, *, inline: bool, qwen_image_3: bool = False
) -> InputAsset:
    """单条 Asset → InputAsset：拿 presigned URL，按需顺手填 raw_bytes + data_url.

    inline=True 时同时下载 bytes 并构造 data URL，让 builder 自由选择
    raw_bytes / data_url / presigned_url（上游字段名各异）。
    """
    # 上游使用对象存储直链，绕过面向浏览器的代理。
    url = await storage.create_presigned_download_url(
        key=asset.storage_key,
        expires_in=DEFAULT_URL_TTL_SECONDS,
        for_upstream=True,
    )
    raw_bytes = b""
    data_url = ""
    mime = asset.mime_type or "image/png"
    if inline:
        if qwen_image_3:
            if asset.kind != "image":
                raise ProviderError(INVALID_REQUEST, "参考素材须为图片")
            try:
                raw_bytes = await storage.get_object_bytes(
                    asset.storage_key,
                    max_bytes=10 * 1024 * 1024,
                )
                metadata = await asyncio.to_thread(probe_qwen_image_metadata, raw_bytes)
                mime = metadata.mime_type
            except (ImageMetadataError, ObjectTooLargeError) as exc:
                raise ProviderError(INVALID_REQUEST, str(exc)) from exc
        else:
            raw_bytes = await storage.get_object_bytes(asset.storage_key)
        b64 = base64.b64encode(raw_bytes).decode("ascii")
        data_url = f"data:{mime};base64,{b64}"
    return InputAsset(
        asset_id=str(asset.id),
        presigned_url=url,
        mime_type=mime if qwen_image_3 else asset.mime_type,
        data_url=data_url,
        raw_bytes=raw_bytes,
    )
