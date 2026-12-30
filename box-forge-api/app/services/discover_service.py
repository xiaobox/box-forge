"""发现页 service。

详见 接口约定
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import json
import logging
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal

from sqlalchemy import ARRAY, Text, Uuid, and_, any_, func, literal, or_, select, tuple_
from sqlalchemy import cast as sa_cast
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.object_storage import ObjectStorage
from app.models import Asset, Favorite, Generation, User
from app.models.project import Project
from app.models.team import TeamPrimary, TeamSecondary
from app.schemas.discover import DiscoverAuthor, DiscoverItem
from app.services.auto_tag_taxonomy import load_taxonomy
from app.services.display_names import display_name_sql
from app.services.feed_visibility import discover_visible_where
from app.services.time_windows import SHANGHAI_TZ as LEADERBOARD_TZ
from app.services.time_windows import generation_category_sql as _category_sql
from app.services.time_windows import shanghai_window_start as _leaderboard_window_start
from app.settings import Settings

logger = logging.getLogger(__name__)

# 发现页预签名 URL TTL（秒）。spec §4.5：300s 单条直签，无 batching cache，
# 直到 P95 > 800ms 才上缓存（YAGNI）。
DEFAULT_DISCOVER_TTL = 300

LEADERBOARD_TOP_N = 10
LEADERBOARD_CACHE_TTL = 60  # 排行榜聚合缓存秒数；榜单容忍 60s 滞后

STATS_CACHE_KEY = "discover:stats:v1"
STATS_CACHE_TTL = 60  # 秒；SSE 乐观更新是前端真源，缓存滞后无感（spec §5.1-4）

# 关键词联想（M2 spec 2026-09-02 §3）：进程内 TTL 缓存，不走 Redis
# ——单进程内足够便宜，多副本各自缓存 5 分钟内数据轻微不一致可接受。
_KEYWORD_CACHE: tuple[float, dict[str, int]] | None = None
KEYWORD_CACHE_TTL = 300.0

# 标签词表统计（M3 review finding #2）：`get_tag_stats()` 的全表 unnest 聚合
# mirror `_KEYWORD_CACHE` 同款进程内 TTL 缓存——它被 `compute_facets` 的
# use_global 分支（无任何筛选/q 的发现页首页，全站最热路径）直接调用，不
# 缓存会让每个空筛选首页请求都重新扫一次 assets.auto_tags 全表。
_TAG_STATS_CACHE: tuple[float, dict[str, Any]] | None = None
TAG_STATS_CACHE_TTL = 300.0

# facets（顺藤摸瓜，M3 spec 2026-09-02）：GET /discover/facets 返回的高频关键词/标签上限。
FACET_KEYWORD_LIMIT = 8
FACET_TAG_LIMIT = 6

# 非 q 模式 facets 的采样上限（2026-09-03）：生产实测带筛选的 feed 首页 1.7s 里 ~1.2s
# 是对筛选范围内全部 ~10 万行 / 75 万个关键词做 unnest 聚合。改为按 feed 同一随机序
# （md5(id || seed)）取前 FACET_SAMPLE_LIMIT 个 id 再聚合——样本与用户看到的顺序一致；
# 筛选范围不超过样本量时计数精确，否则 count 置 None（前端不渲染数字）。
FACET_SAMPLE_LIMIT = 3000


def _leaderboard_generated_where() -> tuple[Any, Any, Any]:
    """锻造榜口径：只数 generated image/video 产出。

    用户删除作品只让 asset 退出 Library/Discover 展示池；已生成过的产出不从榜单扣回。
    """
    return (
        Asset.source == "generated",
        Asset.kind.in_(("image", "video")),
        Generation.deleted_at.is_(None),
    )


def _favorite_count_col() -> Any:
    """每行 asset 的被收藏次数标量子查询。"""
    return (
        select(func.count())
        .select_from(Favorite)
        .where(Favorite.asset_id == Asset.id)
        .correlate(Asset)
        .scalar_subquery()
        .label("favorite_count")
    )


@dataclass(frozen=True)
class Cursor:
    """二元 keyset cursor: (md5 hash hex, asset uuid)。

    不携带 seed —— seed 由调用方（API query param）独立维护，前端
    query key 包含 seed，seed 变化时 TanStack Query 自然丢弃旧 cursor。
    """

    hash: str
    asset_id: uuid.UUID


def encode_cursor(c: Cursor) -> str:
    raw = f"{c.hash}:{c.asset_id}".encode("ascii")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def decode_cursor(s: str) -> Cursor:
    """base64url 反解。失败一律抛 ValueError，由路由层转 422。"""
    pad = "=" * (-len(s) % 4)
    try:
        raw = base64.urlsafe_b64decode(s + pad).decode("ascii")
    except (binascii.Error, UnicodeDecodeError) as exc:
        raise ValueError(f"cursor base64 decode failed: {exc}") from exc

    if ":" not in raw:
        raise ValueError("cursor missing separator")
    hash_part, _, id_part = raw.partition(":")
    if len(hash_part) != 32 or any(c not in "0123456789abcdef" for c in hash_part):
        raise ValueError("cursor hash must be 32 hex chars")
    try:
        asset_id = uuid.UUID(id_part)
    except ValueError as exc:
        raise ValueError(f"cursor asset_id not uuid: {exc}") from exc
    return Cursor(hash=hash_part, asset_id=asset_id)


@dataclass
class FeedResult:
    """`list_feed` 的返回值：items/next_cursor/total 三样 + facets（恒 None）。

    facets 2026-09-03 起拆到 GET /discover/facets（`get_facets`），feed 不再计算；
    字段保留只为响应 schema / CLI 不破。

    `facets` 只能走属性访问（`.facets`）——`list_feed` 历史上返回裸 3 元组，
    调用点（多为 tests/）曾用 `items, _, _ = await service.list_feed(...)`
    这种 3-target unpack；这份 dataclass 不再定义 `__iter__` 兼容它（曾用
    `__iter__` 只吐前三个字段做 shim，隐藏了「新增字段却读不到」的风险），
    改为显式 `.as_tuple()` 返回 `(items, next_cursor, total)`——旧解包写法
    改成 `items, next_cursor, total = (await service.list_feed(...)).as_tuple()`。
    """

    items: list[DiscoverItem]
    next_cursor: Cursor | int | None
    total: int | None
    facets: dict[str, Any] | None = None

    def as_tuple(self) -> tuple[list[DiscoverItem], Cursor | int | None, int | None]:
        """兼容存量 3-target unpack 调用点：`(items, next_cursor, total)`。"""
        return (self.items, self.next_cursor, self.total)


class DiscoverService:
    def __init__(
        self,
        *,
        session: AsyncSession,
        storage: ObjectStorage,
        settings: Settings,
        current_user_id: uuid.UUID | None = None,
        redis: Any | None = None,
    ) -> None:
        self._session = session
        self._storage = storage
        self._settings = settings
        # 用于在 _row_to_item 标 is_mine;stats 端点不消费 ownership,允许 None。
        self._current_user_id = current_user_id
        self._redis = redis

    async def list_feed(
        self,
        *,
        seed: str,
        cursor: Cursor | int | None,
        limit: int,
        kind: str | None = None,
        model_ids: list[str] | None = None,
        team_ids: list[uuid.UUID] | None = None,
        secondary_team_ids: list[uuid.UUID] | None = None,
        project_ids: list[uuid.UUID] | None = None,
        tag_names: list[str] | None = None,
        q: str | None = None,
    ) -> FeedResult:
        """返回 `FeedResult(items, next_cursor, total, facets)`。

        `next_cursor=None` 表示翻到底；存量调用点用
        `items, next_cursor, total = (await service.list_feed(...)).as_tuple()`
        取前三个字段（见 `FeedResult.as_tuple`），`facets` 需改走属性访问。

        q 非空 → 相关度排序 + offset 分页（`_list_feed_search`，M3 spec §4.3）：
        `cursor` 此时须是 `int`（offset，`None` 视为 0），`next_cursor` 返回
        `int | None`。q 为空 → 原随机序 keyset 分页（`cursor` 须是 `Cursor | None`，
        `next_cursor` 返回 `Cursor | None`）——cursor 不携带 seed，seed 错配的
        责任在调用方（前端 query key 变更时丢弃旧 cursor，spec §4.2 契约边界）。

        model_ids: None / [] 表示无 model 筛选;非空 list → WHERE IN(多选)。
        team_ids / secondary_team_ids / project_ids:
        None 跳过筛选;非空 list → WHERE IN(多选)。团队两层为 OR。
        tag_names: None / [] 表示无标签筛选;非空 list 按受控词表分组到各轴
        （词表外的词静默丢弃，不报错）——同轴内 OR（`Asset.auto_tags` 命中
        任一即可，`&&`），跨轴 AND（M2，spec 2026-09-02 §3）。
        q: 内容关键词/prompt 语义搜索，None/空串跳过。
        total: 非 q 模式仅 cursor is None（首页）时计算，与本次筛选同口径；
        带 cursor 的翻页请求恒 None（避免每页重复 COUNT）。q 模式每页恒返回
        `len(search ids)`（已缓存，重算代价可忽略）。
        facets: 恒 `None`——顺藤摸瓜 2026-09-03 起走独立端点 `get_facets`，
        不再挡在首页作品 JSON 前面。
        """
        tag_groups = await self._resolve_tag_groups(tag_names)

        if q:
            offset = cursor if isinstance(cursor, int) else 0
            return await self._list_feed_search(
                q=q,
                offset=offset,
                limit=limit,
                kind=kind,
                model_ids=model_ids,
                team_ids=team_ids,
                secondary_team_ids=secondary_team_ids,
                project_ids=project_ids,
                tag_groups=tag_groups,
            )

        keyset_cursor = cursor if isinstance(cursor, Cursor) else None
        id_stmt = _build_feed_id_query(
            seed=seed,
            cursor=keyset_cursor,
            limit=limit,
            kind=kind,
            model_ids=model_ids,
            team_ids=team_ids,
            secondary_team_ids=secondary_team_ids,
            project_ids=project_ids,
            tag_groups=tag_groups,
        )
        id_rows = (await self._session.execute(id_stmt)).all()
        has_next = len(id_rows) > limit
        id_rows = id_rows[:limit]

        total: int | None = None
        if keyset_cursor is None:
            total = await self.count_feed(
                seed=seed,
                kind=kind,
                model_ids=model_ids,
                team_ids=team_ids,
                secondary_team_ids=secondary_team_ids,
                project_ids=project_ids,
                tag_groups=tag_groups,
            )

        if not id_rows:
            return FeedResult(items=[], next_cursor=None, total=total)

        order = {r.id: i for i, r in enumerate(id_rows)}
        rows = (
            await self._session.execute(_build_feed_rows_query([r.id for r in id_rows], seed))
        ).all()
        rows = sorted(rows, key=lambda r: order[r.id])

        from app.services.asset_card import resolve_project_icon_urls

        live_asset_ids = await self._load_live_asset_ids(rows)
        icon_memo = await resolve_project_icon_urls(rows, storage=self._storage)
        items: list[DiscoverItem] = list(
            await asyncio.gather(
                *[
                    self._row_to_item(r, live_asset_ids=live_asset_ids, icon_url_memo=icon_memo)
                    for r in rows
                ]
            )
        )

        next_cursor: Cursor | None = None
        if has_next and id_rows:
            last = id_rows[-1]
            next_cursor = Cursor(hash=last.h, asset_id=last.id)

        return FeedResult(items=items, next_cursor=next_cursor, total=total)

    async def _list_feed_search(
        self,
        *,
        q: str,
        offset: int,
        limit: int,
        kind: str | None,
        model_ids: list[str] | None,
        team_ids: list[uuid.UUID] | None,
        secondary_team_ids: list[uuid.UUID] | None,
        project_ids: list[uuid.UUID] | None,
        tag_groups: dict[str, list[str]] | None,
    ) -> FeedResult:
        """q 模式：混合检索（`search_service`）相关度排序 + offset 分页（spec §4.3）。

        延迟 import `search_service`——discover_service 是它的依赖（它复用
        `content_match_predicate` / `build_feed_base_predicates`），模块顶层
        互相 import 会成环。
        """
        from app.services.search_service import search_asset_ids

        base_where = build_feed_base_predicates(
            kind=kind,
            model_ids=model_ids,
            team_ids=team_ids,
            secondary_team_ids=secondary_team_ids,
            project_ids=project_ids,
            tag_groups=tag_groups,
        )
        filters_key = _search_filters_key(
            kind=kind,
            model_ids=model_ids,
            team_ids=team_ids,
            secondary_team_ids=secondary_team_ids,
            project_ids=project_ids,
            tag_groups=tag_groups,
        )
        result = await search_asset_ids(
            self._session, self._settings, q=q, base_where=base_where, filters_key=filters_key
        )
        ids = result.ids
        total = len(ids)
        page_ids = ids[offset : offset + limit]
        next_offset = offset + limit if offset + limit < total else None

        if not page_ids:
            return FeedResult(items=[], next_cursor=None, total=total)

        order = {asset_id: i for i, asset_id in enumerate(page_ids)}
        rows = (await self._session.execute(_build_feed_rows_query(page_ids, seed="search"))).all()
        rows = sorted(rows, key=lambda r: order[r.id])

        from app.services.asset_card import resolve_project_icon_urls

        live_asset_ids = await self._load_live_asset_ids(rows)
        icon_memo = await resolve_project_icon_urls(rows, storage=self._storage)
        items: list[DiscoverItem] = list(
            await asyncio.gather(
                *[
                    self._row_to_item(r, live_asset_ids=live_asset_ids, icon_url_memo=icon_memo)
                    for r in rows
                ]
            )
        )
        return FeedResult(items=items, next_cursor=next_offset, total=total)

    async def get_facets(
        self,
        *,
        seed: str,
        kind: str | None = None,
        model_ids: list[str] | None = None,
        team_ids: list[uuid.UUID] | None = None,
        secondary_team_ids: list[uuid.UUID] | None = None,
        project_ids: list[uuid.UUID] | None = None,
        tag_names: list[str] | None = None,
        q: str | None = None,
    ) -> dict[str, Any]:
        """GET /discover/facets：与 feed 同一套筛选参数下的「顺藤摸瓜」高频关键词/标签。

        2026-09-03 从 feed 首页拆出来：生产实测带任一筛选的首页 1.7s 里 ~1.2s 是
        同步算 facets，作品 JSON 被挡在后面晚到 1–2 秒，图片跟着晚。三种互斥模式：
          - 无任何筛选/q → `compute_facets(use_global=True)`，复用全局缓存（精确）；
          - q 非空 → 在 `search_asset_ids` 的候选 id 集（≤300，60s 进程缓存，与 feed
            首页同键直接命中）上聚合，关键词排除 q 词本身；
          - 否则按 feed 同一随机序（同 seed）采样前 `FACET_SAMPLE_LIMIT` 个 id 聚合，
            超过样本量时 count 置 None。
        """
        tag_groups = await self._resolve_tag_groups(tag_names)
        selected_tags = {t for words in (tag_groups or {}).values() for t in words}
        base_where = build_feed_base_predicates(
            kind=kind,
            model_ids=model_ids,
            team_ids=team_ids,
            secondary_team_ids=secondary_team_ids,
            project_ids=project_ids,
            tag_groups=tag_groups,
        )

        if q:
            from app.services.search_service import search_asset_ids

            filters_key = _search_filters_key(
                kind=kind,
                model_ids=model_ids,
                team_ids=team_ids,
                secondary_team_ids=secondary_team_ids,
                project_ids=project_ids,
                tag_groups=tag_groups,
            )
            result = await search_asset_ids(
                self._session, self._settings, q=q, base_where=base_where, filters_key=filters_key
            )
            return await self.compute_facets(ids=result.ids, selected_tags=selected_tags, q=q)

        no_filters = not (
            kind or model_ids or team_ids or secondary_team_ids or project_ids or tag_groups
        )
        if no_filters:
            return await self.compute_facets(use_global=True, selected_tags=selected_tags)
        return await self.compute_facets(
            base_where=base_where, seed=seed, selected_tags=selected_tags
        )

    async def _resolve_tag_groups(self, tag_names: list[str] | None) -> dict[str, list[str]] | None:
        """`tag_names` → 按受控词表分轴分组;词表外的词静默丢弃。

        分组后同轴词在 `build_feed_base_predicates` 里走 OR（`overlap`），
        轴间走 AND（逐轴各加一个 WHERE）。全部词都在词表外时返回 None
        （等价于「无标签筛选」，不是「筛出空集」）。
        """
        if not tag_names:
            return None
        taxonomy = await load_taxonomy(self._session)
        word_axis = {w: axis for axis, words in taxonomy.axes.items() for w in words}
        groups: dict[str, list[str]] = {}
        for name in tag_names:
            axis = word_axis.get(name)
            if axis is None:
                continue
            groups.setdefault(axis, []).append(name)
        return groups or None

    async def count_feed(
        self,
        *,
        seed: str,
        kind: str | None = None,
        model_ids: list[str] | None = None,
        team_ids: list[uuid.UUID] | None = None,
        secondary_team_ids: list[uuid.UUID] | None = None,
        project_ids: list[uuid.UUID] | None = None,
        tag_groups: dict[str, list[str]] | None = None,
    ) -> int:
        """`list_feed` 首页 `total`：与 items 完全同一份谓词（`_build_feed_predicate_stmt`）
        包一层 COUNT，不含 cursor/order/limit——保证不会跟 items 口径漂移。

        q 模式（相关度排序）不经过此函数——`_list_feed_search` 直接用
        `len(SearchResult.ids)` 当 total（spec §4.3）。
        """
        predicate_stmt = _build_feed_predicate_stmt(
            seed=seed,
            kind=kind,
            model_ids=model_ids,
            team_ids=team_ids,
            secondary_team_ids=secondary_team_ids,
            project_ids=project_ids,
            tag_groups=tag_groups,
        )
        count_stmt = select(func.count()).select_from(predicate_stmt.subquery())
        return (await self._session.execute(count_stmt)).scalar_one()

    async def get_stats(self) -> dict[str, Any]:
        """全平台作品 count by category + 按 (model_id, category) 分组的 facet。

        口径与 _build_feed_id_query 完全一致（共 discover_visible_where 谓词，
        feed_visibility 模块；画布作品不计入），保证与 feed 总数不会对不上。

        契约:
          - image_count + video_count + digital_human_count == total
          - sum(m.count for m in models) == total
          - sum 按 kind 分别 == image_count / video_count / digital_human_count
        models 排序:count DESC, model_id ASC(SQL 层稳定)。

        全局聚合结果通过 Redis TTL 缓存 60s，命中时跳过两条全表聚合；redis 不可用退回实时。
        """
        if self._redis is not None:
            try:
                cached = await self._redis.get(STATS_CACHE_KEY)
                if cached is not None:
                    result: dict[str, Any] = json.loads(cached)
                    return result
            except Exception as exc:
                logger.debug("stats cache get failed, falling back to live: %s", exc)
        visible = discover_visible_where()
        cat = _category_sql()
        by_cat_stmt = (
            select(cat.label("category"), func.count().label("c"))
            .select_from(Asset)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*visible)
            .group_by(cat)
        )
        by_model_stmt = (
            select(
                Generation.model_id.label("model_id"),
                cat.label("category"),
                func.count().label("c"),
            )
            .select_from(Asset)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*visible)
            .group_by(Generation.model_id, cat)
            .order_by(func.count().desc(), Generation.model_id.asc())
        )
        cat_rows = (await self._session.execute(by_cat_stmt)).all()
        model_rows = (await self._session.execute(by_model_stmt)).all()
        counts: dict[str, int] = {r.category: r.c for r in cat_rows}
        image_count = counts.get("image", 0)
        video_count = counts.get("video", 0)
        digital_human_count = counts.get("digital_human", 0)
        result = {
            "total": image_count + video_count + digital_human_count,
            "image_count": image_count,
            "video_count": video_count,
            "digital_human_count": digital_human_count,
            "models": [
                {"model_id": r.model_id, "kind": r.category, "count": r.c} for r in model_rows
            ],
        }
        if self._redis is not None:
            try:
                await self._redis.setex(STATS_CACHE_KEY, STATS_CACHE_TTL, json.dumps(result))
            except Exception as exc:
                logger.debug("stats cache setex failed: %s", exc)
        return result

    async def get_tag_stats(self, *, now: float | None = None) -> dict[str, Any]:
        """智能标签受控词表全量 + 每个词的可见作品计数（GET /discover/tags）。

        全词表返回（count=0 的词也列出，前端筛选面板需要完整词表渲染），
        count 口径复用 discover_visible_where()（与 feed / stats 完全同口径，
        软删 asset/generation 与画布作品不计入）。响应恒不含任何「新词建议」数据——
        纳词是后台流程内部状态，不对外暴露。

        5 分钟进程内 TTL 缓存（mirror `load_keyword_counts`，见
        `_TAG_STATS_CACHE`）——`compute_facets` 的 use_global 分支把它拉到
        了发现页最热的无筛选首页路径上，TTL 内直接返回缓存 dict，不发 SQL。
        `now` 参数供测试注入，缺省用 `time.monotonic()`（不受系统时钟调整
        影响）。
        """
        now = now if now is not None else time.monotonic()
        if _TAG_STATS_CACHE is not None:
            cached_at, cached_stats = _TAG_STATS_CACHE
            if now - cached_at < TAG_STATS_CACHE_TTL:
                return cached_stats
        return await _compute_tag_stats(self._session, now=now)

    async def compute_facets(
        self,
        *,
        base_where: list[Any] | None = None,
        ids: Sequence[uuid.UUID] | None = None,
        use_global: bool = False,
        selected_tags: set[str] | None = None,
        q: str | None = None,
        seed: str = "",
    ) -> dict[str, Any]:
        """facets（「顺藤摸瓜」，M3 spec）：当前结果集合的高频关键词/标签。

        调用方三选一传参，互斥：
          - `use_global=True`（无任何筛选/搜索维度）→ 不重新聚合，直接复用
            既有全局缓存：`load_keyword_counts` top8 + `get_tag_stats` 各轴
            合并按 count 降序 top6。
          - `ids` 非 None（q 模式）→ 在这批 id（search 结果候选，相关度序）
            上 `unnest` keywords/auto_tags 聚合；超过 `FACET_SAMPLE_LIMIT`
            时只取前 N 个（相关度序）且 count 全部置 None（与非 q 采样同一
            契约）；关键词结果排除与 `q` 字面相同的词（大小写不敏感）。id
            列表以单个 UUID[] 参数下发（`= ANY($1)`），不展开成 `IN (...)`
            ——一个常见字 exact 命中几万条时 IN 展开会撞 asyncpg 单条 SQL
            32767 个参数上限（2026-09-03 生产 q=要 触发 P1）。
          - 否则用 `base_where`（`build_feed_base_predicates` 产出，与
            items/total 同一份筛选谓词）按 feed 同一随机序（`seed`）采样前
            `FACET_SAMPLE_LIMIT` 个 id 聚合；筛选范围超过样本量时 count 全部
            置 None（排序仍按样本内频次）。
        `selected_tags`：已勾选的标签词，从 tags 结果里排除（继续引导选别的
        维度，而不是回显用户已经选中的东西）。keywords ≤8、tags ≤6（tag 带
        axis，来自受控词表映射；词表外的词不会出现在 tags 结果里）。
        """
        selected = selected_tags or set()
        counts_exact = True

        if use_global:
            keyword_counts = await load_keyword_counts(self._session)
            top_keywords = suggest_keywords(keyword_counts, None, limit=FACET_KEYWORD_LIMIT)
            tag_stats = await self.get_tag_stats()
            tag_candidates: list[tuple[str, str, int]] = [
                (t["tag"], axis_entry["axis"], t["count"])
                for axis_entry in tag_stats["axes"]
                for t in axis_entry["tags"]
                if t["tag"] not in selected
            ]
        else:
            keyword_col = func.unnest(Asset.keywords).label("kw")
            tag_col = func.unnest(Asset.auto_tags).label("tag")

            if ids is not None:
                id_list = list(ids)[:FACET_SAMPLE_LIMIT]
                counts_exact = len(ids) <= FACET_SAMPLE_LIMIT
            else:
                id_list, truncated = await self._sample_feed_ids(base_where or [], seed=seed)
                counts_exact = not truncated
            if not id_list:
                return {"keywords": [], "tags": []}
            id_array = literal(id_list, type_=ARRAY(Uuid(as_uuid=True)))
            kw_stmt = select(keyword_col).where(Asset.id == any_(id_array))
            tag_stmt = select(tag_col).where(Asset.id == any_(id_array))

            kw_sub = kw_stmt.subquery()
            tag_sub = tag_stmt.subquery()
            kw_rows = (
                await self._session.execute(select(kw_sub.c.kw, func.count()).group_by(kw_sub.c.kw))
            ).all()
            tag_rows = (
                await self._session.execute(
                    select(tag_sub.c.tag, func.count()).group_by(tag_sub.c.tag)
                )
            ).all()

            keyword_counts_local: dict[str, int] = {kw: c for kw, c in kw_rows if kw is not None}
            q_norm = q.strip().lower() if q else None
            top_keywords = sorted(
                (
                    (kw, c)
                    for kw, c in keyword_counts_local.items()
                    if q_norm is None or kw.lower() != q_norm
                ),
                key=lambda kv: (-kv[1], kv[0]),
            )[:FACET_KEYWORD_LIMIT]

            tag_counts_local: dict[str, int] = {t: c for t, c in tag_rows if t is not None}
            taxonomy = await load_taxonomy(self._session)
            word_axis = {w: axis for axis, words in taxonomy.axes.items() for w in words}
            tag_candidates = [
                (t, word_axis[t], c)
                for t, c in tag_counts_local.items()
                if t in word_axis and t not in selected
            ]

        tag_candidates.sort(key=lambda item: (-item[2], item[0]))
        top_tags = tag_candidates[:FACET_TAG_LIMIT]

        return {
            "keywords": [
                {"keyword": kw, "count": c if counts_exact else None} for kw, c in top_keywords
            ],
            "tags": [
                {"tag": t, "axis": a, "count": c if counts_exact else None} for t, a, c in top_tags
            ],
        }

    async def _sample_feed_ids(
        self, base_where: list[Any], *, seed: str
    ) -> tuple[list[uuid.UUID], bool]:
        """按 feed 同一随机序取筛选范围内前 `FACET_SAMPLE_LIMIT` 个 asset id。

        多取一行判定是否被截断：`(ids[:limit], truncated)`——未截断说明筛选范围
        整体都在样本里，聚合计数精确。
        """
        h = func.md5(sa_cast(Asset.id, Text) + seed)
        stmt = (
            select(Asset.id)
            .where(*base_where)
            .order_by(h.asc(), Asset.id.asc())
            .limit(FACET_SAMPLE_LIMIT + 1)
        )
        ids = list((await self._session.execute(stmt)).scalars().all())
        return ids[:FACET_SAMPLE_LIMIT], len(ids) > FACET_SAMPLE_LIMIT

    async def _leaderboard_ranked(
        self, period: str, start: datetime
    ) -> list[tuple[uuid.UUID, int]]:
        """窗口内 (owner, 件数) 列表，已按 (件数 desc, 最后出炉 asc, uid) 排好序。

        命中 Redis 直接返回缓存顺序；miss 实时聚合 + 回填。Redis 不可用则退回实时（不阻断）。
        """
        key = f"leaderboard:ranked:{period}"
        if self._redis is not None:
            try:
                cached = await self._redis.get(key)
                if cached is not None:
                    return [(uuid.UUID(u), int(c)) for u, c in json.loads(cached)]
            except Exception as exc:
                logger.debug("leaderboard cache get failed, falling back to live: %s", exc)
        stmt = (
            select(
                Asset.owner_user_id.label("uid"),
                func.count().label("c"),
                func.max(Asset.created_at).label("last_at"),
            )
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*_leaderboard_generated_where(), Asset.created_at >= start)
            .group_by(Asset.owner_user_id)
        )
        rows = (await self._session.execute(stmt)).all()
        ranked = sorted(rows, key=lambda r: (-r.c, r.last_at, str(r.uid)))
        result = [(r.uid, r.c) for r in ranked]
        if self._redis is not None:
            try:
                await self._redis.setex(
                    key, LEADERBOARD_CACHE_TTL, json.dumps([[str(u), c] for u, c in result])
                )
            except Exception as exc:
                logger.debug("leaderboard cache setex failed: %s", exc)
        return result

    async def get_leaderboard(
        self, *, period: Literal["day", "week", "month"], now: datetime | None = None
    ) -> dict[str, Any]:
        """窗口内按 owner 已生成产出数排行 top10 + 当前用户名次。

        口径使用 _leaderboard_generated_where():只数 generated image/video,不因 asset
        删除而扣减；窗口按 Asia/Shanghai 自然周期。聚合一次取全员
        (件数, 最后出炉时间)，团队规模 ≤ 百行，内存排序。
        排序键 (count DESC, max_created ASC, user_id ASC) 与展示完全一致，确定性。
        全局聚合结果通过 Redis TTL 缓存 60s，命中时跳过 GROUP BY；redis 不可用退回实时。
        """
        now = now or datetime.now(UTC)
        start = _leaderboard_window_start(period, now=now)
        ranked = await self._leaderboard_ranked(period, start)

        me_count = next((c for uid, c in ranked if uid == self._current_user_id), 0)
        me_rank = next(
            (i + 1 for i, (uid, _) in enumerate(ranked) if uid == self._current_user_id), None
        )

        top = ranked[:LEADERBOARD_TOP_N]
        users = await self._load_users([uid for uid, _ in top])
        entries = [
            {
                "rank": i + 1,
                "user_id": uid,
                "name": users[uid].name,
                "avatar_url": users[uid].avatar_url,
                "count": c,
                "is_me": uid == self._current_user_id,
            }
            for i, (uid, c) in enumerate(top)
        ]
        return {
            "period": period,
            "window_start": start.astimezone(LEADERBOARD_TZ),
            "entries": entries,
            "me": {"rank": me_rank, "count": me_count},
        }

    async def _load_users(self, ids: list[uuid.UUID]) -> dict[uuid.UUID, Any]:
        """批量取 top 用户的展示信息。空 ids 直接返空（空榜不查库）。"""
        if not ids:
            return {}
        rows = (
            await self._session.execute(
                select(User.id, display_name_sql().label("name"), User.avatar_url).where(
                    User.id.in_(ids)
                )
            )
        ).all()
        return {r.id: r for r in rows}

    async def _load_live_asset_ids(self, rows: Sequence[Any]) -> set[uuid.UUID]:
        """筛出本页 sibling 列表里仍然可访问的 asset id。

        单删 / 批删只软删 Asset,不回写 Generation.output_asset_ids;发现页多图
        切换如果继续暴露已删 sibling,前端会打 /thumb 和 /download-url 404。
        """
        ordered_ids: list[uuid.UUID] = []
        seen: set[uuid.UUID] = set()
        for r in rows:
            for raw_id in r.output_asset_ids or []:
                asset_id = raw_id if isinstance(raw_id, uuid.UUID) else uuid.UUID(str(raw_id))
                if asset_id in seen:
                    continue
                seen.add(asset_id)
                ordered_ids.append(asset_id)

        if not ordered_ids:
            return set()

        result = await self._session.execute(
            select(Asset.id).where(
                Asset.id.in_(ordered_ids),
                Asset.deleted_at.is_(None),
            )
        )
        return set(result.scalars().all())

    async def _row_to_item(
        self,
        r: Any,
        *,
        live_asset_ids: set[uuid.UUID],
        icon_url_memo: dict[str, str] | None = None,
    ) -> DiscoverItem:
        """单行 keyset query 结果 → DiscoverItem。公共字段走 asset_card helper。"""
        from app.services.asset_card import build_attribution_fields, build_card_item_fields

        fields = await build_card_item_fields(
            r,
            storage=self._storage,
            current_user_id=self._current_user_id,
            live_asset_ids=live_asset_ids,
        )
        author = DiscoverAuthor(**fields.pop("author"))
        attribution = await build_attribution_fields(
            r, storage=self._storage, icon_url_memo=icon_url_memo
        )
        return DiscoverItem(
            **fields,
            author=author,
            favorite_count=r.favorite_count,
            category=r.category,
            **attribution,
        )


# kind 筛选的产品分类 → Generation.kind 原生列值域。必须与
# time_windows.generation_category_sql() 的 CASE 分支逐一对应（含 audio 排除：
# feed 只筛 image/video/digital_human 三档，text_to_speech 不是 feed kind）。
_GENERATION_KINDS_BY_CATEGORY: dict[str, tuple[str, ...]] = {
    "image": ("text_to_image",),
    "video": ("text_to_video", "image_to_video"),
    "digital_human": ("digital_human",),
}


def escape_like(s: str) -> str:
    """转义 ILIKE 模式里的 `\\ % _`，让用户输入的字面量不被当通配符（spec §3）。

    调用方必须配 `.ilike(pattern, escape="\\")`——不传 escape kwarg 时 Postgres
    仍按默认 `\\` 转义符解释，但显式传参防止依赖隐式默认。
    """
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def load_keyword_counts(session: AsyncSession, *, now: float | None = None) -> dict[str, int]:
    """`assets.keywords` 全量展开计数，5 分钟进程内缓存（GET /discover/keywords）。

    与 `get_tag_stats()` 同款 unnest/GROUP BY 聚合范式,口径同样是
    `discover_visible_where()`(软删 asset/generation 与画布作品不计入)。TTL 内直接
    返回缓存 dict,不发 SQL——关键词联想是辅助交互,可接受 5 分钟数据滞后。
    `now` 参数供测试注入,缺省用 `time.monotonic()`(不受系统时钟调整影响)。
    """
    now = now if now is not None else time.monotonic()
    if _KEYWORD_CACHE is not None:
        cached_at, cached_counts = _KEYWORD_CACHE
        if now - cached_at < KEYWORD_CACHE_TTL:
            return cached_counts
    return await _compute_keyword_counts(session, now=now)


async def _compute_keyword_counts(
    session: AsyncSession, *, now: float | None = None
) -> dict[str, int]:
    """无视 TTL 重算 `assets.keywords` 全量计数并写回 `_KEYWORD_CACHE`。"""
    global _KEYWORD_CACHE
    now = now if now is not None else time.monotonic()
    col = func.unnest(Asset.keywords).label("kw")
    sub = (
        select(col)
        .select_from(Asset)
        .join(Generation, Asset.generation_id == Generation.id)
        .where(*discover_visible_where())
        .subquery()
    )
    rows = (await session.execute(select(sub.c.kw, func.count()).group_by(sub.c.kw))).all()
    counts = {kw: c for kw, c in rows}
    _KEYWORD_CACHE = (now, counts)
    return counts


async def _compute_tag_stats(session: AsyncSession, *, now: float | None = None) -> dict[str, Any]:
    """无视 TTL 重算标签词表统计并写回 `_TAG_STATS_CACHE`。

    聚合内容见 `DiscoverService.get_tag_stats` 的说明。
    """
    global _TAG_STATS_CACHE
    now = now if now is not None else time.monotonic()
    taxonomy = await load_taxonomy(session)
    col = func.unnest(Asset.auto_tags).label("tag")
    sub = (
        select(col)
        .select_from(Asset)
        .join(Generation, Asset.generation_id == Generation.id)
        .where(*discover_visible_where())
        .subquery()
    )
    rows = (await session.execute(select(sub.c.tag, func.count()).group_by(sub.c.tag))).all()
    counts: dict[str, int] = {t: c for t, c in rows}
    result = {
        "version": taxonomy.version,
        "axes": [
            {
                "axis": axis,
                "tags": [{"tag": w, "count": counts.get(w, 0)} for w in words],
            }
            for axis, words in taxonomy.axes.items()
        ],
    }
    _TAG_STATS_CACHE = (now, result)
    return result


async def refresh_discover_caches(session: AsyncSession) -> None:
    """无视 TTL 重算并写回发现页两份进程内全局缓存（标签统计 + 关键词计数）。

    给 API lifespan 的后台预热任务用（`app.main._discover_cache_refresh_loop`，
    每 240s 一次 < 300s TTL）：生产实测两个 api 副本各自冷缓存时首页 1.9s
    （`load_keyword_counts` 1.0s + `get_tag_stats` 0.25s），预热后请求侧永远
    命中热缓存。
    """
    await _compute_tag_stats(session)
    await _compute_keyword_counts(session)


def suggest_keywords(
    counts: dict[str, int], q: str | None, *, limit: int | None = None
) -> list[tuple[str, int]]:
    """按 `q` 从关键词计数里挑候选,count 降序、词面升序（tie-break 确定性）。

    q 为 None/空串：返回全量热门 top 20(default limit)。
    q 非空：大小写不敏感子串匹配,top 10(default limit)。
    `limit` 显式传参可覆盖两档 default,纯函数不做任何 IO。
    """
    if not q:
        candidates = list(counts.items())
        default_limit = 20
    else:
        q_lower = q.lower()
        candidates = [(kw, c) for kw, c in counts.items() if q_lower in kw.lower()]
        default_limit = 10
    candidates.sort(key=lambda kv: (-kv[1], kv[0]))
    n = limit if limit is not None else default_limit
    return candidates[:n]


def _search_filters_key(
    *,
    kind: str | None,
    model_ids: list[str] | None,
    team_ids: list[uuid.UUID] | None,
    secondary_team_ids: list[uuid.UUID] | None,
    project_ids: list[uuid.UUID] | None,
    tag_groups: dict[str, list[str]] | None,
) -> str:
    """q 模式搜索缓存 key 的筛选指纹：把 q/cursor/limit/seed 之外的全部筛选参数
    规范化拼接成确定性字符串（排序去序敏感）。任何筛选值变化都必须让这串变化，
    否则 `search_service._SEARCH_CACHE` 会在不同筛选下互相读到错误缓存
    （M3 spec 2026-09-02 §4.3）。
    """
    tags_part = "|".join(
        f"{axis}:{','.join(sorted(words))}" for axis, words in sorted((tag_groups or {}).items())
    )
    return "&".join(
        [
            f"kind={kind or ''}",
            f"models={','.join(sorted(model_ids or []))}",
            f"teams={','.join(sorted(str(i) for i in (team_ids or [])))}",
            f"steams={','.join(sorted(str(i) for i in (secondary_team_ids or [])))}",
            f"projects={','.join(sorted(str(i) for i in (project_ids or [])))}",
            f"tags={tags_part}",
        ]
    )


def split_query_terms(q: str) -> list[str]:
    """把 q 按空白切成搜索词：去空、去重（保留首次出现顺序）。

    与前端 `useDiscoverFilters` 的 q 词列表口径一致（搜索框多个词累加，
    `?q=小狗 帽子` 单个 URL 参数用空格连接）。
    """
    seen: set[str] = set()
    terms: list[str] = []
    for term in q.split():
        if term not in seen:
            seen.add(term)
            terms.append(term)
    return terms


def _term_match_predicate(term: str) -> Any:
    pat = f"%{escape_like(term)}%"
    return or_(
        func.array_to_string(Asset.keywords, " ").ilike(pat, escape="\\"),
        Generation.prompt.ilike(pat, escape="\\"),
    )


def content_match_predicate(q: str) -> Any:
    """q 关键词/prompt 精确匹配谓词（M2 ILIKE，spec 2026-09-02 §3）。

    q 按空白切成多个词（`split_query_terms`），**每个词都要命中**（AND）：
    每个词各自「keywords 含该词 OR prompt 含该词」。单个词时与旧行为完全
    等价。向量召回 / 重排仍用整句 q（「小狗 帽子」本来就能表达两个概念）。

    M3 起 q 非空恒走 `search_service`（相关度排序），本谓词只被
    `search_service._fetch_exact_ids` 的 exact 段调用——独立导出成公共函数
    是为了让 exact 匹配口径只有一份真源，不随检索路径演进而漂移
    （M3 spec 2026-09-02 §4.3）。转义 `% _`，防止用户输入被当通配符。
    """
    terms = split_query_terms(q) or [q]
    return and_(*(_term_match_predicate(term) for term in terms))


def build_feed_base_predicates(
    *,
    kind: str | None = None,
    model_ids: list[str] | None = None,
    team_ids: list[uuid.UUID] | None = None,
    secondary_team_ids: list[uuid.UUID] | None = None,
    project_ids: list[uuid.UUID] | None = None,
    tag_groups: dict[str, list[str]] | None = None,
) -> list[Any]:
    """发现页 feed 的筛选谓词列表（不含 q、不含 seed/h/order_by/limit/cursor）。

    以等值 join 条件表达表间关联（恒含 `Asset.generation_id == Generation.id`；
    team 筛选存在时追加 `Asset.owner_user_id == User.id`），调用方可直接
    `select(...).where(*predicates)` 使用而无需显式 `.join()`——SQLAlchemy
    从 WHERE 里的等值条件推导 FROM 列表，不产生 cartesian product（已用
    `EXPLAIN`/编译产出验证）。`_build_feed_predicate_stmt` 与
    `search_service.search_asset_ids` 的 `base_where` 共用同一份，避免筛选
    口径分叉（M3 spec 2026-09-02 §4.3：「不要复制 WHERE」）。

    where 条件按 spec §4.4：仅 generated source / image|video kind / 未软删
    asset+gen / 非画布作品（`discover_visible_where`）。可选 kind / model_ids /
    team_ids / secondary_team_ids / project_ids / tag_groups filter。
    team_ids / secondary_team_ids / project_ids: None / [] 跳过 filter;
    非空团队两层取 OR，并与其它维度 AND。
    tag_groups: None / {} 跳过 filter；非空 dict 按 axis 分组，同轴内 OR
    （`Asset.auto_tags && words`，命中任一即可），轴间 AND（M2，spec 2026-09-02 §3）。
    kind 筛选走 Generation.kind 原生列 IN（对照 _GENERATION_KINDS_BY_CATEGORY），
    而非 category CASE 表达式——等价但能吃上 Generation.kind 上的索引。
    """
    predicates: list[Any] = [
        Asset.generation_id == Generation.id,
        *discover_visible_where(),
    ]
    if kind is not None:
        predicates.append(Generation.kind.in_(_GENERATION_KINDS_BY_CATEGORY[kind]))
    if model_ids:
        predicates.append(Generation.model_id.in_(model_ids))
    team_filters = []
    if team_ids or secondary_team_ids:
        predicates.append(Asset.owner_user_id == User.id)
    if team_ids:
        team_filters.append(User.primary_team_id.in_(team_ids))
    if secondary_team_ids:
        team_filters.append(User.secondary_team_id.in_(secondary_team_ids))
    if team_filters:
        predicates.append(or_(*team_filters))
    if project_ids:
        predicates.append(Asset.project_id.in_(project_ids))
    if tag_groups:
        for words in tag_groups.values():
            predicates.append(Asset.auto_tags.overlap(words))
    return predicates


def _build_feed_predicate_stmt(
    *,
    seed: str,
    kind: str | None = None,
    model_ids: list[str] | None = None,
    team_ids: list[uuid.UUID] | None = None,
    secondary_team_ids: list[uuid.UUID] | None = None,
    project_ids: list[uuid.UUID] | None = None,
    tag_groups: dict[str, list[str]] | None = None,
) -> Any:
    """发现页 feed（随机序 keyset 分页）的完整 WHERE 谓词（不含 order_by / limit / cursor）。

    `_build_feed_id_query` 在此基础上加 cursor 谓词 + order_by + limit；
    `DiscoverService.count_feed` 直接把本函数的产出包一层 `COUNT(*)`——
    两处共用同一份谓词，`total` 与 `items` 保证不会口径漂移。

    q 非空时 `DiscoverService.list_feed` 走 `search_service`（相关度排序 +
    offset 分页），不再经过本函数——筛选谓词本体见 `build_feed_base_predicates`。
    """
    h = func.md5(sa_cast(Asset.id, Text) + seed)
    predicates = build_feed_base_predicates(
        kind=kind,
        model_ids=model_ids,
        team_ids=team_ids,
        secondary_team_ids=secondary_team_ids,
        project_ids=project_ids,
        tag_groups=tag_groups,
    )
    return select(Asset.id, h.label("h")).where(*predicates)


def _build_feed_id_query(
    *,
    seed: str,
    cursor: Cursor | None,
    limit: int,
    kind: str | None = None,
    model_ids: list[str] | None = None,
    team_ids: list[uuid.UUID] | None = None,
    secondary_team_ids: list[uuid.UUID] | None = None,
    project_ids: list[uuid.UUID] | None = None,
    tag_groups: dict[str, list[str]] | None = None,
) -> Any:
    """阶段一：发现页 keyset 查询的窄行版——只 select (id, h)。

    按 (md5(asset_id || seed), asset_id) 升序、跳过 cursor 之前的行；
    `limit + 1` 多取一行用于判定 has_next；调用方再裁回 limit。
    ORDER BY md5 无法走索引是随机序的本质代价，但窄行让排序输入从
    「宽行 × 5 表 JOIN」缩到 partial 索引扫描（spec §4.3）。

    WHERE 部分见 `_build_feed_predicate_stmt`；这里只加 order_by / limit /
    cursor 三样翻页相关的部分。
    """
    h = func.md5(sa_cast(Asset.id, Text) + seed)
    stmt = _build_feed_predicate_stmt(
        seed=seed,
        kind=kind,
        model_ids=model_ids,
        team_ids=team_ids,
        secondary_team_ids=secondary_team_ids,
        project_ids=project_ids,
        tag_groups=tag_groups,
    )
    stmt = stmt.order_by(h.asc(), Asset.id.asc()).limit(limit + 1)
    if cursor is not None:
        stmt = stmt.where(tuple_(h, Asset.id) > (cursor.hash, cursor.asset_id))
    return stmt


def _build_feed_rows_query(ids: list[uuid.UUID], seed: str) -> Any:
    """阶段二：按阶段一选中的 id 集合取宽行（含展示所需的全部 JOIN 字段）。

    无 order/limit/cursor/筛选——那些已经在阶段一的窄行查询里跑过；
    这里只用 `Asset.id.in_(ids)` 命中 ≤ limit+1 行，5 表 JOIN 的代价
    从「全池排序」缩到「单页装配」。h 重算一次（宽行 ≤ 26 行，md5
    开销可忽略），cursor/装配沿用同一份 `h` 字段零改动。
    Project + TeamPrimary/TeamSecondary LEFT JOIN 取展示名（null 兼容历史无归因数据）。
    """
    h = func.md5(sa_cast(Asset.id, Text) + seed)

    return (
        select(
            Asset.id,
            Asset.kind,
            Asset.width,
            Asset.height,
            Asset.duration_seconds,
            Asset.storage_key,
            Asset.thumbnail_storage_key,
            Asset.card_preview_storage_key,
            Asset.owner_user_id,
            Asset.created_at,
            Asset.generation_id,
            Asset.project_id,
            Asset.auto_tags,
            Asset.keywords,
            Asset.caption,
            # 团队归因走创作者「当前团队」(live)：发现页筛选/展示用活值，
            # 与项目活值口径一致；冻结快照仅 usage_service 历史统计用。沿用
            # creator_*_team_id 字段名让 asset_card / schema 零改动。
            User.primary_team_id.label("creator_primary_team_id"),
            User.secondary_team_id.label("creator_secondary_team_id"),
            Generation.prompt,
            Generation.model_id,
            Generation.params,
            Generation.output_asset_ids,
            display_name_sql().label("author_name"),
            User.avatar_url.label("author_avatar_url"),
            h.label("h"),
            _favorite_count_col(),
            _category_sql().label("category"),
            Project.name.label("project_name"),
            Project.color.label("project_color"),
            Project.icon_storage_key.label("project_icon_storage_key"),
            TeamPrimary.name.label("team_name"),
            TeamPrimary.color.label("team_color"),
            TeamSecondary.name.label("secondary_team_name"),
            TeamSecondary.color.label("secondary_team_color"),
        )
        .join(Generation, Generation.id == Asset.generation_id)
        .join(User, User.id == Asset.owner_user_id)
        .outerjoin(Project, Project.id == Asset.project_id)
        .outerjoin(TeamPrimary, TeamPrimary.id == User.primary_team_id)
        .outerjoin(TeamSecondary, TeamSecondary.id == User.secondary_team_id)
        .where(Asset.id.in_(ids))
    )
