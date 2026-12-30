"""画布里的素材：资源库候选（五个页签）与节点素材预览（spec §6.2 / §9.3）。

浏览器绝不直连对象存储：卡片图 / 缩略图走 /api/v1/assets/{id}/card|thumb（derived_media_url），
视频 / 音频播放地址走 create_presigned_download_url（默认改写成同源 /objects/ 代理）。
"""

from __future__ import annotations

import asyncio
import os
import uuid
from typing import Any

from sqlalchemy import any_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.sql_arrays import uuid_array
from app.infra.object_storage import ObjectStorage
from app.models import Asset, Generation
from app.schemas.canvas import CanvasAssetPreviewOut, CanvasLibraryItemOut
from app.services.asset_card import derived_media_url
from app.services.asset_service import DEFAULT_URL_TTL_SECONDS, ReferenceCursor

# 节点素材预览里生成作品的名称：提示词前 20 字（按码位），只用于说明素材来源
NAME_EXCERPT = 20
CANVAS_MEDIA = frozenset({"image", "video", "audio", "text"})
PLAYABLE_MEDIA = frozenset({"video", "audio"})
TAB_FILTERS: dict[str, tuple[Any, ...]] = {
    "image": (Asset.kind == "image",),
    "video": (Asset.kind == "video", Generation.kind != "digital_human"),
    "digital_human": (Asset.kind == "video", Generation.kind == "digital_human"),
    "audio": (Asset.kind == "audio",),
    "text": (Asset.kind == "text",),
}


def excerpt_text(text: str | None, limit: int) -> str | None:
    cleaned = " ".join((text or "").split())
    return cleaned[:limit] or None


def _duration(value: Any) -> float | None:
    return float(value) if value is not None else None


def text_excerpt_of(kind: str, metadata: Any) -> str | None:
    """文本作品的摘要（text_assets.build_text_asset_metadata 写入的 excerpt）；其他类型恒为空。"""
    if kind != "text" or not isinstance(metadata, dict):
        return None
    excerpt = metadata.get("excerpt")
    return excerpt if isinstance(excerpt, str) else None


async def _derived(storage: ObjectStorage, key: str | None, api_path: str) -> str | None:
    if key is None:
        return None
    return await derived_media_url(storage, key=key, api_path=api_path)


async def media_urls_of(
    storage: ObjectStorage,
    *,
    asset_id: uuid.UUID | str,
    kind: str,
    storage_key: str,
    thumbnail_storage_key: str | None,
    card_preview_storage_key: str | None,
) -> tuple[str | None, str | None, str | None]:
    """(卡片图, 缩略图, 原文件地址)。原文件地址给视频 / 音频播放；图片没有任何派生图时
    （上传图不生成卡片图，缩略图只有补扫过的才有）也签原图，免得节点只剩灰块。
    一律是浏览器用的同源地址（不走上游直链）。"""
    card, thumb = await asyncio.gather(
        _derived(storage, card_preview_storage_key, f"/api/v1/assets/{asset_id}/card"),
        _derived(storage, thumbnail_storage_key, f"/api/v1/assets/{asset_id}/thumb"),
    )
    bare_image = kind == "image" and card is None and thumb is None
    media = (
        await storage.create_presigned_download_url(storage_key, expires_in=DEFAULT_URL_TTL_SECONDS)
        if kind in PLAYABLE_MEDIA or bare_image
        else None
    )
    return card, thumb, media


async def _media_urls(
    storage: ObjectStorage, row: Any
) -> tuple[str | None, str | None, str | None]:
    return await media_urls_of(
        storage,
        asset_id=row.id,
        kind=row.kind,
        storage_key=row.storage_key,
        thumbnail_storage_key=row.thumbnail_storage_key,
        card_preview_storage_key=row.card_preview_storage_key,
    )


async def list_library(
    session: AsyncSession,
    storage: ObjectStorage,
    *,
    owner_id: uuid.UUID,
    tab: str,
    cursor: ReferenceCursor | None,
    limit: int,
) -> tuple[list[CanvasLibraryItemOut], ReferenceCursor | None]:
    """本人未删除的生成作品（所属生成也未删除），按 (created_at, id) 倒序 keyset 分页。"""
    stmt = (
        select(
            Asset.id,
            Asset.kind,
            Asset.width,
            Asset.height,
            Asset.duration_seconds,
            Asset.storage_key,
            Asset.thumbnail_storage_key,
            Asset.card_preview_storage_key,
            Asset.extra_metadata,
            Asset.created_at,
            Generation.kind.label("generation_kind"),
            Generation.prompt,
            Generation.model_id,
        )
        .join(Generation, Generation.id == Asset.generation_id)
        .where(
            Asset.owner_user_id == owner_id,
            Asset.deleted_at.is_(None),
            Asset.source == "generated",
            Generation.deleted_at.is_(None),
            *TAB_FILTERS[tab],
        )
        .order_by(Asset.created_at.desc(), Asset.id.desc())
        .limit(limit + 1)
    )
    if cursor is not None:
        stmt = stmt.where(tuple_(Asset.created_at, Asset.id) < (cursor.created_at, cursor.asset_id))
    rows = (await session.execute(stmt)).all()
    has_next = len(rows) > limit
    rows = rows[:limit]
    urls = await asyncio.gather(*[_media_urls(storage, r) for r in rows])
    items = [
        CanvasLibraryItemOut(
            asset_id=r.id,
            # 数字人页签的素材本就是视频（asset.kind='video'），来源类型记为 digital_human
            media=r.kind,
            from_kind=r.generation_kind,
            width=r.width,
            height=r.height,
            duration_seconds=_duration(r.duration_seconds),
            # 卡片图 > 缩略图 > 图片原图（没有派生图时）；视频 / 音频的播放地址不当预览图
            preview_url=card or thumb or (media if r.kind == "image" else None),
            media_url=media,
            text_excerpt=text_excerpt_of(r.kind, r.extra_metadata),
            prompt=r.prompt,
            model_id=r.model_id,
            created_at=r.created_at,
        )
        for r, (card, thumb, media) in zip(rows, urls, strict=True)
    ]
    next_cursor = (
        ReferenceCursor(created_at=rows[-1].created_at, asset_id=rows[-1].id)
        if has_next and rows
        else None
    )
    return items, next_cursor


async def asset_previews(
    session: AsyncSession,
    storage: ObjectStorage,
    *,
    owner_id: uuid.UUID,
    asset_ids: list[uuid.UUID],
    only: set[uuid.UUID] | None = None,
) -> list[CanvasAssetPreviewOut]:
    """按请求顺序去重返回；不存在 / 不属于 owner_id / 已删除的只给 {asset_id, available:false}。

    owner_id 是画布归属人（不是查看者）：管理员只读查看别人的画布时，素材照常显示。
    only 不为空时只查其中的 id，其余一律按不可用返回（只读查看限定为画布里用到的素材）。
    """
    ordered = list(dict.fromkeys(asset_ids))
    queried = ordered if only is None else [i for i in ordered if i in only]
    if not queried:
        return [CanvasAssetPreviewOut(asset_id=i, available=False) for i in ordered]
    rows = (
        await session.execute(
            select(
                Asset.id,
                Asset.kind,
                Asset.mime_type,
                Asset.width,
                Asset.height,
                Asset.duration_seconds,
                Asset.storage_key,
                Asset.thumbnail_storage_key,
                Asset.card_preview_storage_key,
                Asset.source,
                Asset.extra_metadata,
                Asset.generation_id,
                Generation.prompt,
            )
            .outerjoin(Generation, Generation.id == Asset.generation_id)
            .where(
                Asset.id == any_(uuid_array(queried)),
                Asset.owner_user_id == owner_id,
                Asset.deleted_at.is_(None),
                Asset.kind.in_(sorted(CANVAS_MEDIA)),
            )
        )
    ).all()
    visible = {r.id: r for r in rows}
    signed = await asyncio.gather(*[_media_urls(storage, r) for r in visible.values()])
    urls = dict(zip(visible, signed, strict=True))
    out: list[CanvasAssetPreviewOut] = []
    for asset_id in ordered:
        r = visible.get(asset_id)
        if r is None:
            out.append(CanvasAssetPreviewOut(asset_id=asset_id, available=False))
            continue
        card, thumb, media = urls[asset_id]
        name = (
            os.path.basename(r.storage_key)
            if r.source == "upload"
            else excerpt_text(r.prompt, NAME_EXCERPT)
        )
        out.append(
            CanvasAssetPreviewOut(
                asset_id=r.id,
                available=True,
                media=r.kind,
                mime_type=r.mime_type,
                width=r.width,
                height=r.height,
                duration_seconds=_duration(r.duration_seconds),
                card_url=card,
                thumb_url=thumb,
                media_url=media,
                name=name,
                text_excerpt=text_excerpt_of(r.kind, r.extra_metadata),
                generation_id=r.generation_id,
            )
        )
    return out
