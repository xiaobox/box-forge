"""收藏 Pydantic schema。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.asset import CanvasRefOut
from app.schemas.discover import DiscoverAuthor


class FavoriteMutationOut(BaseModel):
    """PUT/DELETE 收藏后返回：新的收藏态 + 被收藏次数（前端乐观 reconcile）。"""

    favorited: bool
    favorite_count: int
    collection_id: uuid.UUID | None = None


class FavoriteRef(BaseModel):
    asset_id: uuid.UUID
    collection_id: uuid.UUID


class FavoriteIdsOut(BaseModel):
    """当前用户的收藏 + 其所在夹，驱动星标态 + 弹层夹下拉。"""

    items: list[FavoriteRef]


class FavoriteItem(BaseModel):
    """收藏页瀑布流单卡。公共字段 mirror DiscoverItem，外加 favorite_count /
    favorited_at（feed-专属，由 FavoriteService 补）。"""

    model_config = ConfigDict(from_attributes=True)

    asset_id: uuid.UUID
    kind: str
    category: Literal["image", "video", "digital_human"] | None = None
    width: int | None = None
    height: int | None = None
    duration_seconds: float | None = None
    thumbnail_url: str | None = None
    card_preview_url: str | None = None
    display_url: str
    author: DiscoverAuthor
    model_id: str
    prompt: str
    params: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    generation_id: uuid.UUID
    sibling_asset_ids: list[uuid.UUID] = Field(default_factory=list)
    is_mine: bool = False
    favorite_count: int = 0
    favorited_at: datetime
    # 归因字段（mirror DiscoverItem）：project_id=Asset.project_id（活值）；team 维度走
    # 创作者当前团队 users.primary_team_id（live）+ LEFT JOIN 字典表取展示名。无归属时 None。
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    project_color: str | None = None
    project_icon_url: str | None = None
    team_id: uuid.UUID | None = None
    team_name: str | None = None
    team_color: str | None = None
    secondary_team_id: uuid.UUID | None = None
    secondary_team_name: str | None = None
    secondary_team_color: str | None = None
    # 智能标签（mirror DiscoverItem）。DB NULL（未打标）归一 []。
    auto_tags: list[str] = Field(default_factory=list)
    # M2 内容关键词（mirror DiscoverItem）。DB NULL 归一 []。
    keywords: list[str] = Field(default_factory=list)
    # M3 语义搜索（mirror DiscoverItem）。DB NULL 原样 None（标量文本，非列表）。
    caption: str | None = None
    # 文本作品摘要 / 字数（mirror AssetPreviewOut）。文本不进发现页与收藏，这里恒为 None。
    text_excerpt: str | None = None
    char_count: int | None = None
    # 作品来源（mirror AssetPreviewOut）：画布作品给出画布与节点，按当前用户算能否打开。
    canvas_ref: CanvasRefOut | None = None


class FavoriteMoveIn(BaseModel):
    collection_id: uuid.UUID


class FavoriteBatchMoveIn(BaseModel):
    asset_ids: list[uuid.UUID] = Field(max_length=100)
    collection_id: uuid.UUID


class FavoriteBatchMoveOut(BaseModel):
    moved_count: int


class FavoriteFeedOut(BaseModel):
    items: list[FavoriteItem]
    next_cursor: str | None = None
