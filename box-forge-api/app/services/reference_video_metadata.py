"""Authoritative reference-video metadata, shared by preflight and task creation."""

from __future__ import annotations

import asyncio
from contextlib import suppress
from weakref import WeakKeyDictionary

from pydantic import ValidationError
from sqlalchemy import cast, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_limits import MAX_VIDEO_UPLOAD_BYTES
from app.infra import thumbnails
from app.infra.object_storage import ObjectStorage, ObjectTooLargeError
from app.models import Asset
from app.schemas.asset import AssetVideoMetadataOut

VIDEO_METADATA_CONCURRENCY = 2
# API processes have one running loop. Keep test/client loops independent as well.
_limits: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore] = WeakKeyDictionary()
_UNREADABLE = "无法读取参考视频信息，请重新上传有效的视频后重试"
_RETRY = "参考视频检查暂时失败，请稍后重试"
_TOO_LARGE = "参考视频超过 200MB，请选择较小的视频"


class VideoMetadataError(ValueError):
    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def cached_video_metadata(asset: Asset) -> AssetVideoMetadataOut | None:
    extra = asset.extra_metadata or {}
    if (
        extra.get(thumbnails.VIDEO_METADATA_PROBE_VERSION_KEY)
        != thumbnails.VIDEO_METADATA_PROBE_VERSION
    ):
        return None
    try:
        return AssetVideoMetadataOut(
            width=asset.width,
            height=asset.height,
            duration_seconds=asset.duration_seconds,
            frame_rate=extra.get("video_fps"),
        )
    except ValidationError:
        return None


async def ensure_video_metadata(asset: Asset, storage: ObjectStorage) -> AssetVideoMetadataOut:
    """Bound both download and ffprobe; cache only complete, verified metadata.

    Caller owns the transaction. No row lock is held during storage/probe work.
    """
    if cached := cached_video_metadata(asset):
        return cached
    if asset.size_bytes > MAX_VIDEO_UPLOAD_BYTES:
        raise VideoMetadataError(_TOO_LARGE)
    loop = asyncio.get_running_loop()
    limit = _limits.setdefault(loop, asyncio.Semaphore(VIDEO_METADATA_CONCURRENCY))
    async with limit:
        # Another request may have filled this in-memory row while we waited.
        if cached := cached_video_metadata(asset):
            return cached
        try:
            blob = await storage.get_object_bytes(
                asset.storage_key, max_bytes=MAX_VIDEO_UPLOAD_BYTES
            )
        except ObjectTooLargeError as exc:
            raise VideoMetadataError(_TOO_LARGE) from exc
        except Exception as exc:
            raise VideoMetadataError(_RETRY, status_code=503) from exc
        task = asyncio.create_task(asyncio.to_thread(thumbnails.probe_video_metadata, blob))
        try:
            try:
                probed = await asyncio.shield(task)
            except asyncio.CancelledError:
                # A cancelled client cannot free the slot while ffprobe still runs.
                with suppress(Exception):
                    await task
                raise
        except (TimeoutError, OSError) as exc:
            raise VideoMetadataError(_RETRY, status_code=503) from exc
        except (ValueError, RuntimeError) as exc:
            raise VideoMetadataError(_UNREADABLE) from exc
        try:
            result = AssetVideoMetadataOut(
                width=probed.width,
                height=probed.height,
                duration_seconds=probed.duration_seconds,
                frame_rate=probed.frame_rate,
            )
        except ValidationError as exc:
            raise VideoMetadataError(_UNREADABLE) from exc
        asset.width = result.width
        asset.height = result.height
        asset.duration_seconds = result.duration_seconds
        asset.extra_metadata = {
            **(asset.extra_metadata or {}),
            "video_fps": result.frame_rate,
            thumbnails.VIDEO_METADATA_PROBE_VERSION_KEY: thumbnails.VIDEO_METADATA_PROBE_VERSION,
        }
        return result


async def preflight_video_metadata(
    session: AsyncSession, asset: Asset, storage: ObjectStorage
) -> AssetVideoMetadataOut:
    """Short transactions for standalone API preflight; never use inside canvas locks.

    Read/authentication finishes before downloading. The conditional update refuses
    a concurrently deleted/replaced asset and merges metadata without losing other keys.
    """
    if session.new or session.dirty or session.deleted:
        # Do not accidentally commit work owned by an internal caller.
        raise VideoMetadataError(_RETRY, status_code=503)
    cached = cached_video_metadata(asset)
    asset_id, owner_id, storage_key = asset.id, asset.owner_user_id, asset.storage_key
    session.expunge(asset)
    await session.commit()
    if cached is not None:
        return cached
    result = await ensure_video_metadata(asset, storage)
    patch = {
        "video_fps": result.frame_rate,
        thumbnails.VIDEO_METADATA_PROBE_VERSION_KEY: thumbnails.VIDEO_METADATA_PROBE_VERSION,
    }
    saved_id = (
        await session.execute(
            update(Asset)
            .where(
                Asset.id == asset_id,
                Asset.owner_user_id == owner_id,
                Asset.kind == "video",
                Asset.deleted_at.is_(None),
                Asset.storage_key == storage_key,
            )
            .values(
                width=result.width,
                height=result.height,
                duration_seconds=result.duration_seconds,
                extra_metadata=cast(Asset.extra_metadata, JSONB).op("||")(cast(patch, JSONB)),
            )
            .returning(Asset.id)
            .execution_options(synchronize_session=False)
        )
    ).scalar_one_or_none()
    await session.commit()
    if saved_id is None:
        raise VideoMetadataError("视频已删除或不可用，请重新选择", status_code=404)
    return result
