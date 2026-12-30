"""Bounded authoritative image headers and optional, ephemeral TIFF previews."""

from __future__ import annotations

import asyncio
import base64
import io
import uuid
from weakref import WeakKeyDictionary

from PIL import Image
from pydantic import ValidationError
from sqlalchemy import cast, func, select, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_limits import IMAGE_UPLOAD_MIME_TYPES, MAX_IMAGE_UPLOAD_BYTES
from app.infra.object_storage import ObjectStorage, ObjectTooLargeError
from app.models import Asset, CanvasTemplate, CanvasTemplateAsset
from app.schemas.asset import AssetImageMetadataOut

IMAGE_METADATA_CONCURRENCY = 2
IMAGE_METADATA_TIMEOUT_SECONDS = 15.0
MAX_IMAGE_HEADER_PIXELS = 64_000_000
MAX_TIFF_PREVIEW_PIXELS = 4_194_304
MAX_PREVIEW_BYTES = 256 * 1024
_PROBE_KEY = "image_metadata_probe"
_PROBE_VERSION = 1
_limits: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore] = WeakKeyDictionary()
_probe_tasks: set[asyncio.Task[AssetImageMetadataOut]] = set()
_UNREADABLE = "无法读取参考图片信息，请重新上传有效的图片"
_RETRY = "参考图片检查暂时失败，请稍后重试"


class ImageMetadataError(ValueError):
    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def probe_image_metadata(raw: bytes, *, preview: bool = True) -> AssetImageMetadataOut:
    """Read original format/geometry. Only bounded TIFFs are decoded for a preview.

    Does not convert or rewrite original bytes. Called in a thread by async callers.
    """
    if not raw or len(raw) > MAX_IMAGE_UPLOAD_BYTES:
        raise ImageMetadataError("图片为空或超过 50MB")
    try:
        with Image.open(io.BytesIO(raw)) as img:
            width, height = img.size
            mime = Image.MIME.get(img.format or "")
            if mime not in IMAGE_UPLOAD_MIME_TYPES or width * height > MAX_IMAGE_HEADER_PIXELS:
                raise ImageMetadataError(_UNREADABLE)
            preview_url = None
            if mime == "image/tiff" and preview:
                if width * height > MAX_TIFF_PREVIEW_PIXELS:
                    raise ImageMetadataError("TIFF 图片过大，无法安全预览，请缩小图片后重试")
                img.load()
                img.thumbnail((400, 400))
                output = io.BytesIO()
                img.convert("RGB").save(output, "JPEG", quality=80)
                encoded = output.getvalue()
                if len(encoded) > MAX_PREVIEW_BYTES:
                    raise ImageMetadataError(_UNREADABLE)
                preview_url = "data:image/jpeg;base64," + base64.b64encode(encoded).decode("ascii")
            else:
                img.verify()
            return AssetImageMetadataOut(
                width=width,
                height=height,
                mime_type=mime,
                size_bytes=len(raw),
                preview_data_url=preview_url,
            )
    except ImageMetadataError:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ImageMetadataError(_UNREADABLE) from exc


def cached_image_metadata(asset: Asset) -> AssetImageMetadataOut | None:
    marker = (asset.extra_metadata or {}).get(_PROBE_KEY)
    if not isinstance(marker, dict) or marker != {
        "version": _PROBE_VERSION,
        "storage_key": asset.storage_key,
    }:
        return None
    try:
        result = AssetImageMetadataOut(
            width=asset.width,
            height=asset.height,
            mime_type=asset.mime_type,
            size_bytes=asset.size_bytes,
        )
    except ValidationError:
        return None
    if (
        result.mime_type not in IMAGE_UPLOAD_MIME_TYPES
        or result.width * result.height > MAX_IMAGE_HEADER_PIXELS
        or result.size_bytes > MAX_IMAGE_UPLOAD_BYTES
    ):
        return None
    return result


def _finished(task: asyncio.Task[AssetImageMetadataOut]) -> None:
    _probe_tasks.discard(task)
    if not task.cancelled():
        task.exception()  # Consume errors after the client timed out/disconnected.


async def _probe_owned_slot(raw: bytes, limit: asyncio.Semaphore) -> AssetImageMetadataOut:
    try:
        return await asyncio.to_thread(probe_image_metadata, raw)
    finally:
        limit.release()


async def read_image_metadata(storage_key: str, storage: ObjectStorage) -> AssetImageMetadataOut:
    """Shared object/header/preview limits for ordinary and template image readers."""
    limit = _limits.setdefault(
        asyncio.get_running_loop(), asyncio.Semaphore(IMAGE_METADATA_CONCURRENCY)
    )
    try:
        async with asyncio.timeout(IMAGE_METADATA_TIMEOUT_SECONDS):
            await limit.acquire()
            transferred = False
            try:
                raw = await storage.get_object_bytes(storage_key, max_bytes=MAX_IMAGE_UPLOAD_BYTES)
                task = asyncio.create_task(_probe_owned_slot(raw, limit))
                _probe_tasks.add(task)
                task.add_done_callback(_finished)
                transferred = True
                result = await asyncio.shield(task)
            finally:
                if not transferred:
                    limit.release()
    except ImageMetadataError:
        raise
    except ObjectTooLargeError as exc:
        raise ImageMetadataError("图片超过 50MB") from exc
    except (TimeoutError, OSError) as exc:
        raise ImageMetadataError(_RETRY, status_code=503) from exc
    except Exception as exc:
        raise ImageMetadataError(_RETRY, status_code=503) from exc
    return result


async def ensure_image_metadata(asset: Asset, storage: ObjectStorage) -> AssetImageMetadataOut:
    """No DB I/O. Cancelled callers leave at most concurrency-limit active probes."""
    cached = cached_image_metadata(asset)
    if cached is not None and cached.mime_type != "image/tiff":
        return cached
    result = await read_image_metadata(asset.storage_key, storage)
    asset.width, asset.height = result.width, result.height
    asset.mime_type, asset.size_bytes = result.mime_type, result.size_bytes
    asset.extra_metadata = {
        **(asset.extra_metadata or {}),
        _PROBE_KEY: {"version": _PROBE_VERSION, "storage_key": asset.storage_key},
    }
    return result


async def preflight_image_metadata(
    session: AsyncSession, asset: Asset, storage: ObjectStorage
) -> AssetImageMetadataOut:
    """Release read transaction before media I/O; reauthorize even a cache hit."""
    if session.new or session.dirty or session.deleted:
        raise ImageMetadataError(_RETRY, status_code=503)
    asset_id, owner_id, key = asset.id, asset.owner_user_id, asset.storage_key
    session.expunge(asset)
    await session.commit()
    result = await ensure_image_metadata(asset, storage)
    patch = {_PROBE_KEY: {"version": _PROBE_VERSION, "storage_key": key}}
    saved = (
        await session.execute(
            update(Asset)
            .where(
                Asset.id == asset_id,
                Asset.owner_user_id == owner_id,
                Asset.kind == "image",
                Asset.deleted_at.is_(None),
                Asset.storage_key == key,
            )
            .values(
                width=result.width,
                height=result.height,
                mime_type=result.mime_type,
                size_bytes=result.size_bytes,
                extra_metadata=func.coalesce(cast(Asset.extra_metadata, JSONB), cast({}, JSONB)).op(
                    "||"
                )(cast(patch, JSONB)),
            )
            .returning(Asset.id)
            .execution_options(synchronize_session=False)
        )
    ).scalar_one_or_none()
    await session.commit()
    if saved is None:
        raise ImageMetadataError("图片已删除或不可用，请重新选择", status_code=404)
    return result


async def template_image_preview(
    session: AsyncSession, template_id: uuid.UUID, asset_id: uuid.UUID, storage: ObjectStorage
) -> AssetImageMetadataOut:
    """Template-table identity, membership and live key are checked before and after I/O."""
    if session.new or session.dirty or session.deleted:
        raise ImageMetadataError(_RETRY, status_code=503)
    query = (
        select(CanvasTemplateAsset)
        .join(CanvasTemplate, CanvasTemplate.id == CanvasTemplateAsset.template_id)
        .where(
            CanvasTemplateAsset.id == asset_id,
            CanvasTemplateAsset.template_id == template_id,
            CanvasTemplateAsset.media == "image",
            CanvasTemplate.deleted_at.is_(None),
        )
    )
    asset = (await session.execute(query)).scalar_one_or_none()
    if asset is None:
        raise ImageMetadataError("图片已删除或不可用，请重新选择", status_code=404)
    key = asset.storage_key
    session.expunge(asset)
    await session.commit()
    result = await read_image_metadata(key, storage)
    still_live = (
        await session.execute(query.where(CanvasTemplateAsset.storage_key == key))
    ).scalar_one_or_none()
    await session.commit()
    if still_live is None:
        raise ImageMetadataError("图片已删除或不可用，请重新选择", status_code=404)
    return result


def validate_qwen_image_metadata(
    width: int | None, height: int | None, mime_type: str, size_bytes: int
) -> None:
    """Pure reference contract; unknown geometry is deferred only by canvas callers."""
    from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_MIME_TYPES

    if mime_type not in QWEN_IMAGE_3_MIME_TYPES:
        raise ImageMetadataError("参考图片格式不支持")
    if not 0 < size_bytes <= 10 * 1024 * 1024:
        raise ImageMetadataError("参考图片须不超过 10MB")
    if (width is not None and not 384 <= width <= 2048) or (
        height is not None and not 384 <= height <= 2048
    ):
        raise ImageMetadataError("参考图片每边须为 384–2048 像素")


def probe_qwen_image_metadata(raw: bytes) -> AssetImageMetadataOut:
    """Worker checks the actual original payload, including a bounded full decode."""
    result = probe_image_metadata(raw, preview=False)
    validate_qwen_image_metadata(result.width, result.height, result.mime_type, result.size_bytes)
    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.load()
    except (OSError, ValueError, SyntaxError) as exc:
        raise ImageMetadataError(_UNREADABLE) from exc
    return result
