"""GET /api/v1/discover/feed + /facets + /stats 路由。"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.model_ids import MODEL_ID_PATTERN
from app.deps import (
    get_db_session,
    get_object_storage,
    get_redis_client,
    get_settings_dep,
    require_scope,
)
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.discover import (
    DiscoverFacetsOut,
    DiscoverFeedOut,
    DiscoverKeywordCount,
    DiscoverKeywordsOut,
    DiscoverLeaderboardOut,
    DiscoverStatsOut,
    DiscoverTagsOut,
)
from app.services.discover_service import (
    DiscoverService,
    decode_cursor,
    encode_cursor,
    load_keyword_counts,
    suggest_keywords,
)
from app.settings import Settings

router = APIRouter(prefix="/discover", tags=["discover"])

# `?model_id=a,b,c` 整体长度 <= 700 (10 个 logical_id × ~64 + 9 逗号)。
_MODEL_ID_LIST_PATTERN = rf"^{MODEL_ID_PATTERN}(?:,{MODEL_ID_PATTERN})*$"
_MAX_MODEL_IDS = 10

# `?tag=a,b` 标签是受控词表里的中文词，不加字符集 pattern（中文标点/字符集
# 校验意义不大），只兜底 max_length 防超大 query string。
# M2 起同轴 OR / 跨轴 AND（spec 2026-09-02 §3），上限从 5 提到 10。
_MAX_TAGS = 10

# `?team_id=uuid,uuid` / `?project_id=uuid` — 最多 20 个 UUID
# （20×36 + 19 逗号 = 739，max_length 保守设 740）
_UUID_LIST_PATTERN = r"^[0-9a-fA-F-]{36}(?:,[0-9a-fA-F-]{36})*$"


def _split_uuid_list(raw: str | None) -> list[uuid.UUID] | None:
    """逗号分隔 UUID 字符串 → list[UUID]。None / 空结果返 None 表示「无筛选」。"""
    if raw is None:
        return None
    ids = [uuid.UUID(tok) for tok in raw.split(",") if tok]
    return ids or None


# feed / facets 两个端点共用同一组筛选 Query 声明（`feed_filters` dependency），
# 参数名、校验、描述只维护一处——两边各写一份必然漂移。
SeedQuery = Annotated[str, Query(min_length=6, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")]


@dataclass(frozen=True)
class FeedFilters:
    """路由层解析好的 feed 筛选参数（不含 seed / cursor / limit），直接展开给 service。"""

    kind: Literal["image", "video", "digital_human"] | None
    model_ids: list[str] | None
    team_ids: list[uuid.UUID] | None
    secondary_team_ids: list[uuid.UUID] | None
    project_ids: list[uuid.UUID] | None
    tag_names: list[str] | None
    q: str | None

    def as_service_kwargs(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "model_ids": self.model_ids,
            "team_ids": self.team_ids,
            "secondary_team_ids": self.secondary_team_ids,
            "project_ids": self.project_ids,
            "tag_names": self.tag_names,
            "q": self.q,
        }


def _split_dedupe(raw: str, *, max_items: int, label: str) -> list[str] | None:
    """逗号分隔 → list；dedupe 保留出现顺序；超上限返 422（前端 cap，后端再防御一遍）。"""
    seen: set[str] = set()
    items: list[str] = []
    for tok in raw.split(","):
        if tok and tok not in seen:
            seen.add(tok)
            items.append(tok)
    if len(items) > max_items:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{label} 最多 {max_items} 个,收到 {len(items)}",
        )
    return items or None


def feed_filters(
    kind: Literal["image", "video", "digital_human"] | None = Query(None),
    model_id: str | None = Query(
        None,
        max_length=700,
        pattern=_MODEL_ID_LIST_PATTERN,
        description="单个 model_id 或逗号分隔多个 (最多 10 个),例 `veo3,gpt-image-2`",
    ),
    team_id: str | None = Query(
        None,
        max_length=740,
        pattern=_UUID_LIST_PATTERN,
        description="逗号分隔的一级团队 UUID 列表 (最多 20 个)",
    ),
    secondary_team_id: str | None = Query(
        None,
        max_length=740,
        pattern=_UUID_LIST_PATTERN,
        description="逗号分隔的二级团队 UUID 列表 (最多 20 个)",
    ),
    project_id: str | None = Query(
        None,
        max_length=740,
        pattern=_UUID_LIST_PATTERN,
        description="逗号分隔的项目 UUID 列表 (最多 20 个)",
    ),
    tag: str | None = Query(
        None,
        max_length=200,
        description="逗号分隔的智能标签 (最多 10 个,同轴 OR、跨轴 AND)",
    ),
    q: str | None = Query(
        None,
        max_length=120,
        description=(
            "内容语义搜索（混合检索：关键词/prompt 精确命中优先 + 向量召回 + 重排，"
            "M3 spec §4.3）；多个词用空格连接（最多 60 字），精确段每个词都要命中；"
            "非空时按相关度排序、cursor 改用 `o:<offset>` 形式"
        ),
    ),
) -> FeedFilters:
    # 首尾空白裁掉、截到 60 字符（前端 5 个词 × ≤12 字的包络）后空串等价于「未传」；
    # max_length=120 只挡原始超长 query string，挡不住纯空白输入或裁前超 60 字符的输入。
    q_normalized = q.strip()[:60] or None if q is not None else None
    return FeedFilters(
        kind=kind,
        model_ids=_split_dedupe(model_id, max_items=_MAX_MODEL_IDS, label="model_id")
        if model_id is not None
        else None,
        team_ids=_split_uuid_list(team_id),
        secondary_team_ids=_split_uuid_list(secondary_team_id),
        project_ids=_split_uuid_list(project_id),
        tag_names=_split_dedupe(tag, max_items=_MAX_TAGS, label="tag") if tag is not None else None,
        q=q_normalized,
    )


@router.get("/feed", response_model=DiscoverFeedOut)
async def feed(
    seed: SeedQuery,
    cursor: str | None = Query(None, max_length=128),
    limit: int = Query(24, ge=1, le=48),
    filters: FeedFilters = Depends(feed_filters),
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> DiscoverFeedOut:
    # q 是否非空决定 cursor 该按哪种游标解析（M3 spec §4.3：q 模式用 `o:<offset>`，
    # 非 q 模式用 keyset base64，两者互斥——收到另一种形态一律 422）。
    parsed_cursor: Any = None
    if filters.q is not None:
        if cursor is None:
            parsed_cursor = 0
        elif cursor.startswith("o:"):
            offset_str = cursor[2:]
            if not offset_str.isdigit():
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_CONTENT, detail="非法 offset 游标"
                )
            parsed_cursor = int(offset_str)
        else:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="搜索模式（q 非空）只接受 o:<offset> 形式的游标",
            )
    elif cursor is not None:
        if cursor.startswith("o:"):
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="非搜索模式（q 为空）不支持 offset 游标",
            )
        try:
            parsed_cursor = decode_cursor(cursor)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    service = DiscoverService(
        session=session, storage=storage, settings=settings, current_user_id=user.id
    )
    result = await service.list_feed(
        seed=seed, cursor=parsed_cursor, limit=limit, **filters.as_service_kwargs()
    )
    next_cursor = result.next_cursor
    if isinstance(next_cursor, int):
        encoded_cursor: str | None = f"o:{next_cursor}"
    elif next_cursor is not None:
        encoded_cursor = encode_cursor(next_cursor)
    else:
        encoded_cursor = None
    return DiscoverFeedOut(
        items=result.items,
        next_cursor=encoded_cursor,
        total=result.total,
        facets=DiscoverFacetsOut(**result.facets) if result.facets is not None else None,
    )


@router.get("/facets", response_model=DiscoverFacetsOut)
async def facets(
    seed: SeedQuery,
    filters: FeedFilters = Depends(feed_filters),
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> DiscoverFacetsOut:
    """「顺藤摸瓜」高频关键词/标签，筛选参数与 /feed 完全同一套（含 seed：非 q 模式
    按 feed 同序采样，样本与用户看到的顺序一致）。从 feed 首页拆出（2026-09-03）：
    作品 JSON 先回，chip 后到。"""
    service = DiscoverService(
        session=session, storage=storage, settings=settings, current_user_id=user.id
    )
    return DiscoverFacetsOut(**(await service.get_facets(seed=seed, **filters.as_service_kwargs())))


@router.get("/stats", response_model=DiscoverStatsOut)
async def stats(
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
    redis: Any = Depends(get_redis_client),
) -> DiscoverStatsOut:
    service = DiscoverService(session=session, storage=storage, settings=settings, redis=redis)
    return DiscoverStatsOut(**(await service.get_stats()))


@router.get("/tags", response_model=DiscoverTagsOut)
async def tags(
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> DiscoverTagsOut:
    service = DiscoverService(session=session, storage=storage, settings=settings)
    return DiscoverTagsOut(**(await service.get_tag_stats()))


@router.get("/keywords", response_model=DiscoverKeywordsOut)
async def keywords(
    q: str | None = Query(
        None,
        max_length=30,
        description="联想关键词前缀/子串；为空返回全量热门 top20",
    ),
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
) -> DiscoverKeywordsOut:
    counts = await load_keyword_counts(session)
    suggestions = suggest_keywords(counts, q)
    return DiscoverKeywordsOut(
        items=[DiscoverKeywordCount(keyword=kw, count=c) for kw, c in suggestions]
    )


@router.get("/leaderboard", response_model=DiscoverLeaderboardOut)
async def leaderboard(
    period: Literal["day", "week", "month"] = Query("week"),
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
    redis: Any = Depends(get_redis_client),
) -> DiscoverLeaderboardOut:
    service = DiscoverService(
        session=session, storage=storage, settings=settings, current_user_id=user.id, redis=redis
    )
    return DiscoverLeaderboardOut(**(await service.get_leaderboard(period=period)))
