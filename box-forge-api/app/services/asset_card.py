"""discover / favorites feed 共享的「行 → 卡片公共字段」装配。

两条 feed 的 asset 卡片字段（预签名 display/thumb URL、is_mine、sibling 过滤）
完全一致，抽出避免两份漂移。favorite_count / favorited_at 等 feed-专属字段
由各 service 自行补到 item 上。
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

from app.infra.object_storage import ObjectStorage

# 预签名 URL TTL（秒），对齐 DiscoverService.DEFAULT_DISCOVER_TTL
CARD_URL_TTL = 300


async def _none() -> None:
    """asyncio.gather 里占位一个即时返回 None 的 awaitable（无对应 storage_key 时用）。"""
    return None


async def derived_media_url(storage: ObjectStorage, *, key: str, api_path: str) -> str:
    """派生图（thumb/card）URL 三态：代理（现状）/ public-read 稳定 / 分桶 presign 备选。

    `media_direct_urls=False`（默认）：返回现状的 `api_path`（走 Caddy 反代 + 后端
    /thumb /card 端点），零行为变化。`media_direct_urls=True` 时按
    `media_derived_public_read` 二选一：public-read 对象走零签名的稳定 URL；否则
    走长窗口 presign（`create_presigned_download_url` 的 direct 分支已自动加长窗口）。
    """
    settings = storage.settings
    if not settings.media_direct_urls:
        return api_path
    if settings.media_derived_public_read:
        return storage.public_object_url(key)
    return await storage.create_presigned_download_url(key, expires_in=86_400)


async def build_card_item_fields(
    r: Any,
    *,
    storage: ObjectStorage,
    current_user_id: uuid.UUID | None,
    live_asset_ids: set[uuid.UUID],
) -> dict[str, Any]:
    """单行 keyset 结果 → 卡片公共字段 dict（display/thumb URL + is_mine + sibling）。

    r 需含：id, kind, width, height, duration_seconds, storage_key,
    thumbnail_storage_key, card_preview_storage_key, owner_user_id, created_at,
    generation_id, prompt, model_id, params, output_asset_ids, author_name,
    author_avatar_url, auto_tags, keywords, caption。
    """
    display_url, thumbnail_url, card_preview_url = await asyncio.gather(
        storage.create_presigned_download_url(r.storage_key, expires_in=CARD_URL_TTL),
        derived_media_url(
            storage, key=r.thumbnail_storage_key, api_path=f"/api/v1/assets/{r.id}/thumb"
        )
        if r.thumbnail_storage_key
        else _none(),
        derived_media_url(
            storage, key=r.card_preview_storage_key, api_path=f"/api/v1/assets/{r.id}/card"
        )
        if r.card_preview_storage_key
        else _none(),
    )
    is_mine = current_user_id is not None and r.owner_user_id == current_user_id
    sibling_asset_ids = [
        asset_id
        for s in (r.output_asset_ids or [])
        for asset_id in [s if isinstance(s, uuid.UUID) else uuid.UUID(str(s))]
        if asset_id in live_asset_ids
    ]
    return {
        "asset_id": r.id,
        "kind": r.kind,
        "width": r.width,
        "height": r.height,
        "duration_seconds": (float(r.duration_seconds) if r.duration_seconds is not None else None),
        "thumbnail_url": thumbnail_url,
        "card_preview_url": card_preview_url,
        "display_url": display_url,
        "author": {"name": r.author_name, "avatar_url": r.author_avatar_url},
        "model_id": r.model_id,
        "prompt": r.prompt,
        "params": r.params or {},
        "created_at": r.created_at,
        "generation_id": r.generation_id,
        "sibling_asset_ids": sibling_asset_ids,
        "is_mine": is_mine,
        "auto_tags": list(r.auto_tags) if r.auto_tags else [],
        "keywords": list(r.keywords) if r.keywords else [],
        "caption": r.caption,
    }


async def resolve_project_icon_urls(rows: Any, *, storage: ObjectStorage) -> dict[str, str]:
    """收集本页去重后的 project icon key，并行 presign，返回 {key: url}。

    发现页/收藏页同页常见多行同一 project；逐行 presign 会对同一 icon_storage_key
    重复签名。调用方把结果作为 memo 传给 build_attribution_fields，命中 memo 时
    跳过 presign。
    """
    keys = sorted({k for r in rows if (k := getattr(r, "project_icon_storage_key", None))})
    if not keys:
        return {}
    urls = await asyncio.gather(
        *[storage.create_presigned_download_url(k, expires_in=CARD_URL_TTL) for k in keys]
    )
    return dict(zip(keys, urls, strict=True))


async def build_attribution_fields(
    r: Any, *, storage: ObjectStorage, icon_url_memo: dict[str, str] | None = None
) -> dict[str, Any]:
    """行 → 归属字段（project + 一级/二级团队）。discover / favorites feed 共用，避免漂移。

    r 需含：project_id, project_name, project_color, project_icon_storage_key,
    creator_primary_team_id, team_name, team_color, creator_secondary_team_id,
    secondary_team_name, secondary_team_color。
    icon_storage_key 存在则预签名（本地 HMAC，无网络）；icon_url_memo 命中时跳过
    presign（调用方先用 resolve_project_icon_urls 批量去重签好）。
    """
    icon_key = getattr(r, "project_icon_storage_key", None)
    if icon_key and icon_url_memo is not None and icon_key in icon_url_memo:
        project_icon_url = icon_url_memo[icon_key]
    elif icon_key:
        project_icon_url = await storage.create_presigned_download_url(
            icon_key, expires_in=CARD_URL_TTL
        )
    else:
        project_icon_url = None
    return {
        "project_id": r.project_id,
        "project_name": r.project_name,
        "project_color": r.project_color,
        "project_icon_url": project_icon_url,
        "team_id": r.creator_primary_team_id,
        "team_name": r.team_name,
        "team_color": r.team_color,
        "secondary_team_id": r.creator_secondary_team_id,
        "secondary_team_name": r.secondary_team_name,
        "secondary_team_color": r.secondary_team_color,
    }
