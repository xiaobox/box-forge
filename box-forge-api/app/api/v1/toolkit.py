from __future__ import annotations

import asyncio
import io
import time
import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_current_user, get_db_session, get_object_storage, get_settings_dep
from app.infra.object_storage import ObjectStorage
from app.models.asset import Asset
from app.models.user import User
from app.observability.logging import get_logger
from app.settings import Settings
from app.toolkit.sprite import engine
from app.toolkit.sprite.schemas import SpriteConfigOut, SpriteExtractOut, SpriteInfo, SpriteItem

router = APIRouter(prefix="/toolkit", tags=["toolkit"])
logger = get_logger(__name__)

_ALLOWED_METHODS = {"auto", "chroma", "matting"}

_S3_SEM_LIMIT = 16  # 并发 S3 客户端上限，防止大 sprite 集引发 fd / 连接数峰刺


class SpriteCountExceededError(Exception):
    """精灵数量超过配置上限时由 _process 抛出。"""

    def __init__(self, count: int) -> None:
        self.count = count
        super().__init__(f"sprite count {count} exceeded limit")


@router.get("/sprite/config", response_model=SpriteConfigOut)
async def sprite_config(
    settings: Settings = Depends(get_settings_dep),
    _user: User = Depends(get_current_user),
) -> SpriteConfigOut:
    methods = ["auto", "chroma"]
    if settings.sprite_matting_enabled:
        methods.append("matting")
    return SpriteConfigOut(
        enabled=settings.toolkit_enabled,
        matting_enabled=settings.sprite_matting_enabled,
        max_upload_mb=settings.sprite_max_upload_mb,
        methods=methods,
    )


_EXT_BY_FORMAT = {
    "PNG": ("png", "image/png"),
    "JPEG": ("jpg", "image/jpeg"),
    "WEBP": ("webp", "image/webp"),
}


def _process(
    img: Image.Image,
    params: engine.Params,
    matting_enabled: bool,
    max_count: int = 2000,
) -> dict[str, Any]:
    """线程池：extract + 把每个 sprite / preview 编码成 PNG 字节（CPU）。"""
    result = engine.extract(img, params, matting_enabled)
    info = result["info"]
    if len(result["sprites"]) > max_count:
        raise SpriteCountExceededError(len(result["sprites"]))
    sprites: list[dict[str, Any]] = []
    for s in result["sprites"]:
        x0, y0, x1, y1 = s["bbox"]
        sprites.append(
            {
                "index": s["index"],
                "name": f"sprite_{s['index']:03d}_{x1 - x0}x{y1 - y0}.png",
                "bbox": list(s["bbox"]),
                "w": x1 - x0,
                "h": y1 - y0,
                "area": s["area"],
                "png": engine.rgba_to_png_bytes(s["rgba"]),
            }
        )
    preview_png = engine.rgba_to_png_bytes(
        engine.rgb_to_rgba(engine.checker_preview(result["out_rgb"], result["alpha"]))
    )
    return {"info": info, "sprites": sprites, "preview_png": preview_png}


async def _load_image_bytes(
    *,
    file: UploadFile | None,
    asset_id: str | None,
    user: User,
    session: AsyncSession,
    storage: ObjectStorage,
    max_mb: int,
    request: Request | None = None,
) -> bytes:
    if (file is None) == (asset_id is None):
        raise HTTPException(400, "请选择一张图片（上传或从我的作品选）")
    if file is not None:
        # 早期拒绝：content-length 头存在且明确超限时，无需读取完整文件体
        if request is not None:
            cl_header = request.headers.get("content-length")
            if cl_header is not None:
                try:
                    if int(cl_header) > max_mb * 1024 * 1024:
                        raise HTTPException(413, f"图片超过 {max_mb}MB 上限")
                except ValueError:
                    pass  # 无法解析则跳过，靠后置检查兜底
        raw = await file.read()
        if len(raw) > max_mb * 1024 * 1024:
            raise HTTPException(413, f"图片超过 {max_mb}MB 上限")
        return raw
    # asset_id 路径（Task 6 测试覆盖）
    try:
        aid = uuid.UUID(asset_id or "")
    except ValueError:
        raise HTTPException(404, "找不到这张图片") from None
    res = await session.execute(
        select(Asset).where(
            Asset.id == aid,
            Asset.owner_user_id == user.id,
            Asset.deleted_at.is_(None),
            Asset.kind == "image",
        )
    )
    asset = res.scalar_one_or_none()
    if asset is None:
        raise HTTPException(404, "找不到这张图片")
    return await storage.get_object_bytes(asset.storage_key)


@router.post("/sprite/extract", response_model=SpriteExtractOut)
async def sprite_extract(
    request: Request,
    file: UploadFile | None = File(None),
    asset_id: str | None = Form(None),
    method: str = Form("auto"),
    sensitivity: float = Form(1.0, ge=0.1, le=4.0),
    min_area: int = Form(800, ge=0),
    pad: int = Form(8, ge=0, le=256),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> SpriteExtractOut:
    if not settings.toolkit_enabled:
        raise HTTPException(404, "功能未开启")
    if method not in _ALLOWED_METHODS:
        raise HTTPException(400, "未知的去背方式")

    raw = await _load_image_bytes(
        file=file,
        asset_id=asset_id,
        user=user,
        session=session,
        storage=storage,
        max_mb=settings.sprite_max_upload_mb,
        request=request,
    )

    def _decode(raw_bytes: bytes) -> Image.Image:
        decoded = Image.open(io.BytesIO(raw_bytes))
        decoded.load()  # 25MB PNG 解码 100-500ms,不能阻塞事件循环
        return decoded

    try:
        img = await run_in_threadpool(_decode, raw)
    except Exception:
        raise HTTPException(400, "无法读取该图片") from None

    fmt = (img.format or "PNG").upper()
    if fmt in _EXT_BY_FORMAT:
        src_ext, src_ct = _EXT_BY_FORMAT[fmt]
    else:
        src_ext = fmt.lower()
        src_ct = Image.MIME.get(fmt, "application/octet-stream")

    params = engine.Params(
        method=method,
        sensitivity=sensitivity,
        min_area=min_area,
        pad=pad,
        matting_model=settings.sprite_matting_model,
    )
    t0 = time.time()
    max_count = settings.sprite_max_count
    try:
        processed = await run_in_threadpool(
            _process, img, params, settings.sprite_matting_enabled, max_count
        )
    except engine.MattingUnavailable:
        if method == "matting":
            raise HTTPException(400, "AI 去背暂未开启，请改用『色键』或『自动』") from None
        params.method = "chroma"
        try:
            processed = await run_in_threadpool(
                _process, img, params, settings.sprite_matting_enabled, max_count
            )
        except SpriteCountExceededError as exc:
            raise HTTPException(
                400, f"精灵数量过多（{exc.count} 个），请调高『最小面积』后重试"
            ) from None
        except Exception:
            logger.exception("sprite_extract_chroma_fallback_failed")
            raise HTTPException(500, "提取失败") from None
        processed["info"]["matting_fallback"] = True
    except SpriteCountExceededError as exc:
        raise HTTPException(
            400, f"精灵数量过多（{exc.count} 个），请调高『最小面积』后重试"
        ) from None
    except HTTPException:
        raise
    except Exception:
        logger.exception("sprite_extract_failed")
        raise HTTPException(500, "提取失败") from None

    # ── 持久化到 US3 + 预签名（有界并发，防大 sprite 集 fd 峰刺）──
    run_id = uuid.uuid4()
    prefix = f"toolkit/sprite/{user.id}/{run_id}"
    expiry = settings.sprite_run_url_expiry_seconds
    source_key = f"{prefix}/source.{src_ext}"
    preview_key = f"{prefix}/preview.png"
    sprite_keys = [f"{prefix}/sprites/{s['name']}" for s in processed["sprites"]]
    sem = asyncio.Semaphore(_S3_SEM_LIMIT)

    async def _put(key: str, data: bytes, ct: str) -> None:
        async with sem:
            await storage.put_object_bytes(key, data, ct)

    async def _presign(key: str) -> str:
        async with sem:
            return await storage.create_presigned_download_url(key, expiry)

    try:
        await asyncio.gather(
            _put(source_key, raw, src_ct),
            _put(preview_key, processed["preview_png"], "image/png"),
            *[
                _put(k, s["png"], "image/png")
                for k, s in zip(sprite_keys, processed["sprites"], strict=False)
            ],
        )
        source_url, preview_url = await asyncio.gather(
            _presign(source_key),
            _presign(preview_key),
        )
        sprite_urls = await asyncio.gather(*[_presign(k) for k in sprite_keys])
    except Exception:
        logger.exception("sprite_persist_failed")
        raise HTTPException(500, "提取失败") from None

    info = processed["info"]
    elapsed = int((time.time() - t0) * 1000)
    items = [
        SpriteItem(
            index=s["index"],
            name=s["name"],
            bbox=s["bbox"],
            w=s["w"],
            h=s["h"],
            area=s["area"],
            url=url,
        )
        for s, url in zip(processed["sprites"], sprite_urls, strict=False)
    ]
    return SpriteExtractOut(
        info=SpriteInfo(
            bg=[int(v) for v in info["bg"]],
            uniform=bool(info["uniform"]),
            saturated_channel=info["saturated_channel"],
            method_used=info["method_used"],
            matting_fallback=bool(info.get("matting_fallback", False)),
            size=list(info["size"]),
            count=int(info["count"]),
            elapsed_ms=elapsed,
            run_id=str(run_id),
        ),
        preview_url=preview_url,
        source_url=source_url,
        sprites=items,
    )
