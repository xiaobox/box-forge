"""asset 路由。"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.access import ensure_canvas_upload_allowed
from app.canvas.sql_arrays import uuid_array
from app.deps import (
    AuthContext,
    get_current_auth,
    get_db_session,
    get_object_storage,
    get_settings_dep,
    require_browser_user,
    require_scope,
)
from app.infra.object_storage import ObjectStorage
from app.models import Asset, Generation, User
from app.observability.events import DISCOVER_EVENTS_CHANNEL, Event, EventBus
from app.schemas.asset import (
    AssetAliveIn,
    AssetAliveOut,
    AssetAudioCandidatesOut,
    AssetBatchDeleteIn,
    AssetBatchDeleteOut,
    AssetDownloadUrlOut,
    AssetImageMetadataOut,
    AssetReferenceCandidatesOut,
    AssetTextOut,
    AssetVideoCandidatesOut,
    AssetVideoMetadataOut,
    UploadUrlIn,
    UploadUrlOut,
)
from app.schemas.notification import AssetDeletedNotification
from app.services.asset_card import derived_media_url
from app.services.asset_service import (
    AssetService,
    ReferenceCursor,
    decode_reference_cursor,
    encode_reference_cursor,
)
from app.services.discover_service import STATS_CACHE_KEY
from app.services.reference_image_metadata import ImageMetadataError, preflight_image_metadata
from app.services.reference_video_metadata import VideoMetadataError, preflight_video_metadata
from app.settings import Settings

# 直链模式(media_direct_urls=True)下 302 重定向的公共缓存头——比派生图本身的
# 1 年 immutable 短得多,因为重定向目标 URL(presign / public-read)本身会变
# (presign 有过期时间、换 key 后 URL 也变),缓存太久会让浏览器命中过期跳转。
_DIRECT_REDIRECT_CACHE_HEADERS = {"Cache-Control": "public, max-age=600"}

log = logging.getLogger(__name__)

router = APIRouter(prefix="/assets", tags=["assets"])


@router.post("/upload-url", response_model=UploadUrlOut)
async def create_upload_url(
    payload: UploadUrlIn,
    user: User = Depends(require_scope("asset:upload")),
    auth: AuthContext = Depends(get_current_auth),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> UploadUrlOut:
    if payload.purpose == "canvas":
        await ensure_canvas_upload_allowed(auth, session, settings)
    service = AssetService(session=session, settings=settings, storage=storage)
    try:
        result = await service.create_upload_url(
            owner_id=user.id,
            filename=payload.filename,
            mime_type=payload.mime_type,
            size_bytes=payload.size_bytes,
            kind=payload.kind,
            purpose=payload.purpose,
            duration_seconds=payload.duration_seconds,
            width=payload.width,
            height=payload.height,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return UploadUrlOut(
        asset_id=result.asset_id,
        upload_url=result.upload_url,
        storage_key=result.storage_key,
        expires_in=result.expires_in,
    )


@router.post("/alive", response_model=AssetAliveOut)
async def probe_alive_assets(
    payload: AssetAliveIn,
    user: User = Depends(require_scope("asset:download")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetAliveOut:
    """Batch alive probe — returns subset of ids whose asset row is not soft-deleted.

    复用 download-url 探活会触发 N 次 presigned URL 签发（每个走 S3 sign），
    给「再次生成」回填带来 200-500ms 卡顿。这里走一次 DB query，零 S3 调用。
    跨用户 alive 信息允许（owner check 留给 DELETE / DOWNLOAD 等敏感操作；
    asset_id 是 UUID v4 不可枚举，与现有 download-url 接口的口径一致）。
    """
    service = AssetService(session=session, settings=settings, storage=storage)
    alive = await service.filter_alive_asset_ids(asset_ids=payload.ids)
    return AssetAliveOut(alive_ids=[uuid.UUID(s) for s in alive])


def _parse_reference_cursor(cursor: str | None) -> ReferenceCursor | None:
    """三个「从作品中选」候选端点共用：坏 cursor 统一 422（防止 500）。"""
    if cursor is None:
        return None
    try:
        return decode_reference_cursor(cursor)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.get("/reference-candidates", response_model=AssetReferenceCandidatesOut)
async def list_reference_candidates(
    cursor: str | None = Query(None, max_length=160),
    limit: int = Query(36, ge=1, le=72),
    user: User = Depends(require_scope("asset:download")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetReferenceCandidatesOut:
    parsed_cursor = _parse_reference_cursor(cursor)

    service = AssetService(session=session, settings=settings, storage=storage)
    items, next_cursor = await service.list_reference_image_candidates(
        owner_id=user.id,
        limit=limit,
        cursor=parsed_cursor,
    )
    return AssetReferenceCandidatesOut(
        items=items,
        next_cursor=encode_reference_cursor(next_cursor) if next_cursor is not None else None,
    )


@router.get("/audio-candidates", response_model=AssetAudioCandidatesOut)
async def list_audio_candidates(
    cursor: str | None = Query(None, max_length=160),
    limit: int = Query(24, ge=1, le=60),
    user: User = Depends(require_scope("asset:download")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetAudioCandidatesOut:
    parsed_cursor = _parse_reference_cursor(cursor)

    service = AssetService(session=session, settings=settings, storage=storage)
    items, next_cursor = await service.list_generated_audio_candidates(
        owner_id=user.id,
        limit=limit,
        cursor=parsed_cursor,
    )
    return AssetAudioCandidatesOut(
        items=items,
        next_cursor=encode_reference_cursor(next_cursor) if next_cursor is not None else None,
    )


@router.get("/generated-video-candidates", response_model=AssetVideoCandidatesOut)
async def list_generated_video_candidates(
    cursor: str | None = Query(None, max_length=160),
    limit: int = Query(24, ge=1, le=60),
    user: User = Depends(require_scope("asset:download")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetVideoCandidatesOut:
    parsed_cursor = _parse_reference_cursor(cursor)

    service = AssetService(session=session, settings=settings, storage=storage)
    items, next_cursor = await service.list_generated_video_candidates(
        owner_id=user.id,
        limit=limit,
        cursor=parsed_cursor,
    )
    return AssetVideoCandidatesOut(
        items=items,
        next_cursor=encode_reference_cursor(next_cursor) if next_cursor is not None else None,
    )


@router.post("/{asset_id}/image-metadata", response_model=AssetImageMetadataOut)
async def get_asset_image_metadata(
    asset_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> AssetImageMetadataOut:
    asset = (
        await session.execute(
            select(Asset).where(
                Asset.id == asset_id,
                Asset.owner_user_id == user.id,
                Asset.deleted_at.is_(None),
                Asset.kind == "image",
            )
        )
    ).scalar_one_or_none()
    if asset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    try:
        return await preflight_image_metadata(session, asset, storage)
    except ImageMetadataError as exc:
        raise HTTPException(exc.status_code, detail=str(exc)) from exc


@router.post("/{asset_id}/image-preview", response_model=AssetImageMetadataOut)
async def get_asset_image_preview(
    asset_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> AssetImageMetadataOut:
    """Same live cross-user image-read contract as download-url; no PAT expansion."""
    asset = (
        await session.execute(
            select(Asset)
            .join(User, User.id == Asset.owner_user_id)
            .where(Asset.id == asset_id, Asset.deleted_at.is_(None), Asset.kind == "image")
        )
    ).scalar_one_or_none()
    if asset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    try:
        return await preflight_image_metadata(session, asset, storage)
    except ImageMetadataError as exc:
        raise HTTPException(exc.status_code, detail=str(exc)) from exc


@router.post("/{asset_id}/video-metadata", response_model=AssetVideoMetadataOut)
async def get_asset_video_metadata(
    asset_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> AssetVideoMetadataOut:
    asset = (
        await session.execute(
            select(Asset).where(
                Asset.id == asset_id,
                Asset.owner_user_id == user.id,
                Asset.deleted_at.is_(None),
                Asset.kind == "video",
            )
        )
    ).scalar_one_or_none()
    if asset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    try:
        return await preflight_video_metadata(session, asset, storage)
    except VideoMetadataError as exc:
        raise HTTPException(exc.status_code, detail=str(exc)) from exc


@router.get("/{asset_id}/download-url", response_model=AssetDownloadUrlOut)
async def get_asset_download_url(
    asset_id: uuid.UUID,
    user: User = Depends(require_scope("asset:download")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetDownloadUrlOut:
    service = AssetService(session=session, settings=settings, storage=storage)
    result = await service.create_download_url(asset_id=asset_id, viewer=user)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    return result


@router.get("/{asset_id}/text", response_model=AssetTextOut)
async def get_asset_text(
    asset_id: uuid.UUID,
    user: User = Depends(require_scope("asset:download")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetTextOut:
    """文本作品全文走 API（浏览器不直连对象存储，text spec §4.3）。"""
    service = AssetService(session=session, settings=settings, storage=storage)
    result = await service.get_text_content(asset_id=asset_id, viewer=user)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    return result


# 稳定 thumbnail URL,字节内容永远不变 → Cache-Control immutable 一年。
# 浏览器以 URL 为 cache key,跨 session/天数 一律命中。
# 之前是 presigned URL 5min 翻新一次,长 session 浏览同一张图被重下 ~12 次/h。
_THUMB_CACHE_HEADERS = {
    "Cache-Control": "public, max-age=31536000, immutable",
}


@router.get(
    "/{asset_id}/thumb",
    responses={
        200: {"content": {"image/jpeg": {}}, "description": "Thumbnail JPEG bytes"},
        404: {"description": "Asset not found, deleted, or no thumbnail"},
    },
    response_class=Response,
)
async def get_asset_thumbnail(
    asset_id: uuid.UUID,
    request: Request,
) -> Response:
    """Public thumbnail proxy with 1-year immutable cache.

    无 auth: thumbnail 是 400px JPEG 缩略图(~10-50KB),敏感性低;asset_id UUIDv4
    不可枚举,跟原 presigned URL 链路同等"不可猜"的安全模型,跨用户 GET 允许
    (与 /download-url 口径一致,详见 asset_service.create_download_url 注释)。

    手工 short-lived session: 跟 SSE 端点同样的考量 ——
    Response 在写 body 期间 client 断开时,Depends(get_db_session) 的 yield-dep
    清理在 asyncpg connection.close() 处会被 cancel,导致连接漏(详见
    feedback_basehttpmiddleware_avoid + resolve_current_user_for_sse 设计)。
    这里 Response 是一次性 buffer (thumbnail ~10-50KB,不是流),但 dep yield
    清理仍发生在 send 完后 —— 安全起见用 manual factory。
    """
    factory = request.app.state.session_factory
    storage: ObjectStorage = request.app.state.storage
    settings = request.app.state.settings

    async with factory() as session:
        row = (
            await session.execute(
                select(Asset.thumbnail_storage_key).where(
                    Asset.id == asset_id,
                    Asset.deleted_at.is_(None),
                )
            )
        ).first()
        if row is None or row[0] is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        thumb_key: str = row[0]
    # session closed here, before we await the (potentially slow) S3 read

    if settings.media_direct_urls:
        # direct 模式：字节不再经 Python/EIP，302 到浏览器可直连的 URL
        # （presign 或 public-read，derived_media_url 内部按 flag 二选一）。
        url = await derived_media_url(
            storage, key=thumb_key, api_path=f"/api/v1/assets/{asset_id}/thumb"
        )
        return RedirectResponse(
            url, status_code=status.HTTP_302_FOUND, headers=_DIRECT_REDIRECT_CACHE_HEADERS
        )

    try:
        body = await storage.get_object_bytes(thumb_key)
    except Exception as exc:
        # US3 端口短暂不可达 / object 已被 cleanup_deleted_asset 删但 row 还在 ——
        # best-effort 返 404,前端 <img onError> 已经 fallback 到 download_url
        log.warning("thumbnail_fetch_failed asset_id=%s key=%s err=%s", asset_id, thumb_key, exc)
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc

    return Response(
        content=body,
        media_type="image/jpeg",
        headers={
            **_THUMB_CACHE_HEADERS,
            # Strong ETag from key tail + len ——内容不变 ETag 不变,等价 immutable
            "ETag": f'"thumb-{asset_id.hex}-{len(body)}"',
        },
    )


# 稳定 card preview URL,内容不变 → 同 thumb 的 1 年 immutable 缓存。
_CARD_CACHE_HEADERS = {
    "Cache-Control": "public, max-age=31536000, immutable",
}


@router.get(
    "/{asset_id}/card",
    responses={
        200: {"content": {"image/webp": {}}, "description": "Card preview WebP bytes"},
        404: {"description": "Asset not found, deleted, or no card preview"},
    },
    response_class=Response,
)
async def get_asset_card_preview(
    asset_id: uuid.UUID,
    request: Request,
) -> Response:
    """Public 900px WebP card preview proxy,1 年 immutable 缓存。

    安全/会话模型与 get_asset_thumbnail 完全一致:无 auth(asset_id UUIDv4
    不可枚举,跨用户 GET 允许),manual short-lived session(避免 client 断开时
    yield-dep 清理在 connection.close() 处被 cancel 导致连接漏)。
    """
    factory = request.app.state.session_factory
    storage: ObjectStorage = request.app.state.storage
    settings = request.app.state.settings

    async with factory() as session:
        row = (
            await session.execute(
                select(Asset.card_preview_storage_key).where(
                    Asset.id == asset_id,
                    Asset.deleted_at.is_(None),
                )
            )
        ).first()
        if row is None or row[0] is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        card_key: str = row[0]
    # session closed here, before the (potentially slow) S3 read

    if settings.media_direct_urls:
        # direct 模式：字节不再经 Python/EIP，302 到浏览器可直连的 URL。
        url = await derived_media_url(
            storage, key=card_key, api_path=f"/api/v1/assets/{asset_id}/card"
        )
        return RedirectResponse(
            url, status_code=status.HTTP_302_FOUND, headers=_DIRECT_REDIRECT_CACHE_HEADERS
        )

    try:
        body = await storage.get_object_bytes(card_key)
    except Exception as exc:
        # US3 短暂不可达 / object 已被 cleanup 删但 row 还在 —— best-effort 404,
        # 前端 <img onError> 已 fallback 到 thumb/display_url
        log.warning("card_preview_fetch_failed asset_id=%s key=%s err=%s", asset_id, card_key, exc)
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc

    return Response(
        content=body,
        media_type="image/webp",
        headers={
            **_CARD_CACHE_HEADERS,
            "ETag": f'"card-{asset_id.hex}-{len(body)}"',
        },
    )


@dataclass(frozen=True)
class _DeletedFacts:
    generation_id: uuid.UUID | None
    model_id: str | None
    generation_kind: str | None
    from_canvas: bool


# 预查询没查到（他人 / 不存在 / 已删）时的兜底：各项为空，不当画布作品。
_NO_DELETED_FACTS = _DeletedFacts(None, None, None, False)


async def _deleted_event_facts(
    session: AsyncSession, *, owner_id: uuid.UUID, asset_ids: list[uuid.UUID]
) -> dict[uuid.UUID, _DeletedFacts]:
    """删除推送要的事实（在软删之前查）：生成 id、模型、生成类型、是否画布作品。"""
    rows = (
        await session.execute(
            select(
                Asset.id,
                Asset.generation_id,
                Generation.model_id,
                Generation.kind,
                Generation.canvas_node_run_id,
            )
            .join(Generation, Generation.id == Asset.generation_id, isouter=True)
            .where(
                Asset.id == any_(uuid_array(asset_ids)),
                Asset.owner_user_id == owner_id,
                Asset.deleted_at.is_(None),
            )
        )
    ).all()
    return {r[0]: _DeletedFacts(r[1], r[2], r[3], r[4] is not None) for r in rows}


@router.post("/batch_delete", response_model=AssetBatchDeleteOut)
async def batch_delete_assets(
    payload: AssetBatchDeleteIn,
    request: Request,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> AssetBatchDeleteOut:
    """批量软删 owner 自己的 assets,最多 100 个一批。

    单事务软删 + per-asset enqueue cleanup job + per-asset publish SSE,沿用
    single delete 协议。
    他人 / 不存在 / 已被软删过的 id 一律 mix 进 not_found_count
    (前两类防 id 探测;already_deleted 折进来是因为对用户而言"已经不在了"
    与"不存在"在产品语义上等价 —— UI 通常显示「已删除 N 张」)。
    """
    service = AssetService(session=session, settings=settings, storage=storage)

    # 软删前先查删除推送要的事实（软删后就查不到了）
    facts_by_asset = await _deleted_event_facts(
        session, owner_id=user.id, asset_ids=list(payload.asset_ids)
    )

    result = await service.batch_delete_assets(owner_id=user.id, asset_ids=list(payload.asset_ids))

    if result.deleted:
        arq_pool = request.app.state.arq_pool
        event_bus = request.app.state.event_bus
        for asset_id in result.deleted:
            try:
                await arq_pool.enqueue_job("cleanup_deleted_asset", str(asset_id))
            except Exception as exc:
                log.warning(
                    "enqueue cleanup_deleted_asset failed asset_id=%s err=%s",
                    asset_id,
                    exc,
                )
            facts = facts_by_asset.get(asset_id, _NO_DELETED_FACTS)
            await _publish_deleted_event(
                event_bus,
                owner_id=user.id,
                asset_id=asset_id,
                generation_kind=facts.generation_kind,
                generation_id=facts.generation_id,
                model_id=facts.model_id,
                from_canvas=facts.from_canvas,
            )

    return AssetBatchDeleteOut(
        deleted_count=len(result.deleted),
        not_found_count=len(result.not_found) + len(result.already_deleted),
        deleted_ids=result.deleted,
    )


@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_asset(
    asset_id: uuid.UUID,
    request: Request,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    service = AssetService(session=session, settings=settings, storage=storage)

    # 删除推送要的事实（generation_id 让前端就地从 generation 卡片拆掉这张图）。
    # 在软删之前查，因为软删后就查不到了。
    facts_by_asset = await _deleted_event_facts(session, owner_id=user.id, asset_ids=[asset_id])
    facts = facts_by_asset.get(asset_id, _NO_DELETED_FACTS)

    try:
        newly_deleted = await service.delete_asset(owner_id=user.id, asset_id=asset_id)
    except LookupError:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from None

    if newly_deleted:
        arq_pool = request.app.state.arq_pool
        try:
            await arq_pool.enqueue_job("cleanup_deleted_asset", str(asset_id))
        except Exception as exc:
            log.warning("enqueue cleanup_deleted_asset failed asset_id=%s err=%s", asset_id, exc)

        event_bus = request.app.state.event_bus
        await _publish_deleted_event(
            event_bus,
            owner_id=user.id,
            asset_id=asset_id,
            generation_kind=facts.generation_kind,
            generation_id=facts.generation_id,
            model_id=facts.model_id,
            from_canvas=facts.from_canvas,
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _derive_category(generation_kind: str | None) -> str:
    """Map Generation.kind → discover category bucket (image/video/digital_human/audio/text)."""
    if generation_kind == "text_to_image":
        return "image"
    if generation_kind == "digital_human":
        return "digital_human"
    if generation_kind == "text_to_speech":
        return "audio"
    if generation_kind == "text_generation":
        return "text"
    return "video"


async def _publish_deleted_event(
    event_bus: EventBus,
    *,
    owner_id: uuid.UUID,
    asset_id: uuid.UUID,
    generation_kind: str | None,
    generation_id: uuid.UUID | None,
    model_id: str | None,
    from_canvas: bool = False,
) -> None:
    """Publish 'asset_deleted' to user:{owner_id}:notifications 并 fan-out
    'asset_removed' 到 DISCOVER_EVENTS_CHANNEL。任一发布失败都不阻断 DELETE。
    """
    try:
        notification = AssetDeletedNotification(asset_id=asset_id, generation_id=generation_id)
        await event_bus.publish(
            f"user:{owner_id}:notifications",
            Event(type="asset_deleted", payload=notification.model_dump(mode="json")),
        )
    except Exception as exc:  # pragma: no cover
        log.warning("publish asset_deleted failed: %s", exc)

    if generation_id is None:
        # upload 参考图(无 generation)从未计入 discover feed/stats —— fan-out
        # asset_removed 会让前端实时计数凭空 -1;user channel 上面已照发。
        return

    category = _derive_category(generation_kind)
    if category in ("audio", "text") or from_canvas:
        # 语音、文本与画布作品不进发现页,feed 谓词本来就排除;fan-out 会让 stats
        # chips 计数漂移(与 succeeded 侧 _publish_user_notification 同款豁免)。
        return

    try:
        discover_payload: dict[str, Any] = {"category": category}
        if model_id is not None:
            discover_payload["model_id"] = model_id
        await event_bus.publish(
            DISCOVER_EVENTS_CHANNEL,
            Event(type="asset_removed", payload=discover_payload),
        )
    except Exception as exc:  # pragma: no cover
        log.warning("publish discover asset_removed failed: %s", exc)

    # discover_service.get_stats 有 60s TTL 缓存;主动失效让本次删除后下次读
    # 立即重算,避免前端 onAssetDeleted / 实时 chip 校准拿到滞后计数（同款见
    # notify.py 的 succeeded fan-out）。event_bus 是 RedisEventBus 时其
    # `_client` 就是共享 redis 客户端；InMemoryEventBus 无此属性,getattr
    # 兜底跳过。
    redis_client = getattr(event_bus, "_client", None)
    if redis_client is not None:
        try:
            await redis_client.delete(STATS_CACHE_KEY)
        except Exception as exc:  # pragma: no cover
            log.debug("stats cache invalidate failed: %s", exc)
