"""发现页 Pydantic schema。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.asset import CanvasRefOut


class DiscoverAuthor(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    avatar_url: str | None = None


class DiscoverItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    asset_id: uuid.UUID
    kind: Literal["image", "video"]
    # 三档互斥大分类（按 Generation.kind 派生）。None 表示旧 favorites feed 行未设。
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
    # 历史 generation 的 raw params dict (jsonb)。前端 lightbox 展示「生成参数」+
    # seed,与 Library 详情页一致。default {} 保兼容 (老 generation.params 可能为 NULL)。
    params: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    generation_id: uuid.UUID
    # 同一 generation 的所有 output asset_id 顺序列表(含当前 asset_id 自身)。
    # 前端 AssetViewer 用来渲染底部 thumb 条 + 左右箭头切换;长度 1 时不渲染。
    # 注:这里出 raw output_asset_ids 列表,**不过滤已软删**;前端 lazy 拉 display_url
    # 时若 404 即认为不可用,从条上隐藏。简化 view-side query,避免多 round-trip。
    sibling_asset_ids: list[uuid.UUID] = Field(default_factory=list)
    # 当前请求用户是否为该作品的拥有者。前端 lightbox 据此切按钮文案
    # (「再次生成」/「做同款」),两种 ownership 都可点。
    is_mine: bool = False
    # 被收藏次数（公开社交信号）。老 feed 行 default 0。
    favorite_count: int = 0
    # 归因字段（F10）：project_id 来自 Asset.project_id（活值）；team 维度走创作者
    # 「当前团队」users.primary_team_id（live，2026-06-18 起，与冻结快照解耦）+ LEFT
    # JOIN 字典表取展示名。创作者无团队 / 无项目时对应字段 None。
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
    # 智能标签（受控词表，跨 用途/风格/色调 3 轴）。DB NULL（未打标）归一 []。
    auto_tags: list[str] = Field(default_factory=list)
    # M2 内容关键词（自由名词，含上位词链，走搜索框不进受控词表）。DB NULL 归一 []。
    keywords: list[str] = Field(default_factory=list)
    # M3 语义搜索（spec 2026-09-02 §5）：VLM 生成的一句话画面描述。DB NULL 原样 None
    # （不像 auto_tags/keywords 归一空数组——caption 是标量文本，None 表示未打标或
    # 未命中，前端据此判断要不要渲染）。embedding 向量本身永不进任何 API schema。
    caption: str | None = None
    # 文本作品摘要 / 字数（mirror AssetPreviewOut）。文本不进发现页与收藏，这里恒为 None。
    text_excerpt: str | None = None
    char_count: int | None = None
    # 作品来源（mirror AssetPreviewOut）。画布作品不进发现页，这里恒为 None。
    canvas_ref: CanvasRefOut | None = None


class DiscoverFacetKeyword(BaseModel):
    """facets.keywords 单条：某关键词在当前结果集合里的出现次数（M3 spec）。

    count 为 None 表示按样本估算的排序（筛选范围超过 `FACET_SAMPLE_LIMIT`，
    2026-09-03），前端不渲染数字。
    """

    keyword: str
    count: int | None = None


class DiscoverFacetTag(BaseModel):
    """facets.tags 单条：某受控标签在当前结果集合里的出现次数，附所属分类轴（M3 spec）。

    count 为 None 同 `DiscoverFacetKeyword.count`。
    """

    tag: str
    axis: str
    count: int | None = None


class DiscoverFacetsOut(BaseModel):
    """「顺藤摸瓜」：当前筛选结果集合里的高频关键词/标签，辅助继续筛选。

    2026-09-03 起走独立端点 GET /discover/facets（与 feed 同一套筛选参数）——
    生产实测它在 feed 首页同步计算要 ~1.2s，把作品 JSON 挡在后面。keywords ≤8、
    tags ≤6，已排除当前已选中的 tag 与 q 词本身。
    """

    keywords: list[DiscoverFacetKeyword] = Field(default_factory=list)
    tags: list[DiscoverFacetTag] = Field(default_factory=list)


class DiscoverFeedOut(BaseModel):
    items: list[DiscoverItem]
    next_cursor: str | None = None
    # 命中总数。非搜索模式（q 为空，随机序 keyset 分页）仅首页（cursor=None）
    # 计算，带 cursor 的翻页请求恒 None（避免每页重复跑一次全量 COUNT，
    # spec 2026-09-02 §3）。搜索模式（q 非空，`o:<offset>` 分页）每页恒返回
    # 同一个 total——候选 id 列表已缓存,重算代价可忽略（M3 spec §4.3）。
    total: int | None = None
    # 顺藤摸瓜 facets：2026-09-03 起恒 None（改走 GET /discover/facets），字段保留
    # 只为 schema / CLI 不破。
    facets: DiscoverFacetsOut | None = None


class DiscoverModelCount(BaseModel):
    """单个 (model_id, kind) 组合的作品计数,facet 用。

    每个 logical_id 当前只绑定一个 kind(ModelEntry.kind 编译期固定),
    所以同 model_id 不会跨 kind 出现两行。schema 仍按 (model_id, kind)
    分组以让 SQL/前端 facet 不必查 ModelEntry 元数据。
    """

    model_config = ConfigDict(from_attributes=True)

    model_id: str
    kind: Literal["image", "video", "digital_human"]
    count: int


class DiscoverStatsOut(BaseModel):
    """发现页全平台作品 stats。

    契约:
      - image_count + video_count + digital_human_count == total
      - sum(m.count for m in models) == total
      - sum(m.count for m if m.kind == "image") == image_count
      - sum(m.count for m if m.kind == "video") == video_count
      - sum(m.count for m if m.kind == "digital_human") == digital_human_count
    """

    total: int
    image_count: int
    video_count: int
    digital_human_count: int = 0
    models: list[DiscoverModelCount] = Field(default_factory=list)


class DiscoverTagCount(BaseModel):
    """单个标签的作品计数。count 口径 = 发现页 discover_visible_where()（与 feed/stats 同口径）。"""

    tag: str
    count: int


class DiscoverTagAxis(BaseModel):
    """单条分类轴（用途/风格/色调）下的全部词表条目，count=0 的词也列出。"""

    axis: str
    tags: list[DiscoverTagCount] = Field(default_factory=list)


class DiscoverTagsOut(BaseModel):
    """GET /discover/tags：受控词表全量 + 每个词的可见作品计数。

    响应恒不含任何「新词建议」数据——那是后台纳词流程内部状态，不对外暴露。
    """

    version: int
    axes: list[DiscoverTagAxis] = Field(default_factory=list)


class DiscoverKeywordCount(BaseModel):
    """单个关键词联想候选：`assets.keywords` 全量计数里的一条。"""

    keyword: str
    count: int


class DiscoverKeywordsOut(BaseModel):
    """GET /discover/keywords：关键词联想候选列表（q 空 → 热门 top20，非空 → 子串匹配 top10）。"""

    items: list[DiscoverKeywordCount] = Field(default_factory=list)


class LeaderboardEntry(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rank: int
    user_id: uuid.UUID
    name: str
    avatar_url: str | None = None
    count: int
    is_me: bool = False


class LeaderboardMe(BaseModel):
    rank: int | None = None
    count: int = 0


class DiscoverLeaderboardOut(BaseModel):
    period: Literal["day", "week", "month"]
    window_start: datetime
    entries: list[LeaderboardEntry] = Field(default_factory=list)
    me: LeaderboardMe
