"""发现页 M3 混合语义检索：精确匹配 + pgvector 召回 + 重排。

接口约定 §4.3。
算法：
  exact = ids where keywords/prompt ILIKE (M2 谓词) ∧ base_where          # 段①
  qvec  = embed_query(q)
  vec   = SELECT id WHERE base_where ∧ embedding IS NOT NULL
          ORDER BY embedding<=>qvec LIMIT limit, keep sim >= min_similarity  # 段②
  cand  = exact (原序) ++ (vec − exact)
  head  = cand[:50] → rerank(query=q, docs=[caption+keywords]) → 按 relevance 排序，
          但 exact 命中恒排在 vector-only 命中之前（两层各自内部按 rerank 排序）   # 段③
  return head ++ cand[50:]
向量化/重排任何一步失败都优雅降级（不炸检索）：embed 失败 → 只返回 exact；
rerank 失败/超时 → 候选保持原序（exact 层在前，vector 层在后，各自内部保持
DB 查询序）。
"""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Asset, Generation
from app.services.discover_service import content_match_predicate
from app.services.embed_service import embed_query
from app.settings import Settings

logger = logging.getLogger(__name__)

# 候选池上限（exact ++ vector-only 合并后的总量），也是 pgvector 召回的 LIMIT。
CANDIDATE_LIMIT = 300
# exact 段命中数上限（按创建时间新→旧取前 N）。一个常见字（生产 q=要）能 ILIKE
# 命中几万条，不设上限会把几万个 UUID 塞进 `_SEARCH_CACHE`（60s × ≤200 条）、
# 响应 total 与 facets 的 id 参数（2026-09-03 P1：asyncpg 32767 参数上限）。
EXACT_HIT_LIMIT = 5000
# 送入 rerank 的候选数上限；超出的尾部原样追加在结果末尾，不重排。
RERANK_HEAD_SIZE = 50
# rerank 请求超时（秒）——超时/任何异常都视为降级信号（跳过重排，候选原序返回）。
RERANK_TIMEOUT = 3.0

# (q, filters_key) -> (计算时刻 time.monotonic() 秒, 结果)。进程内 TTL 缓存，
# 避免用户输入停顿间隙(联想/翻页)反复打向量化+重排接口——同 discover_service
# 的 `_KEYWORD_CACHE` 范式，多副本各自缓存、轻微不一致可接受。
_SEARCH_CACHE: dict[tuple[str, str], tuple[float, SearchResult]] = {}
SEARCH_CACHE_TTL = 60.0
SEARCH_CACHE_MAX = 200


@dataclass(frozen=True)
class SearchResult:
    """混合检索结果：相关度排序后的 asset id 列表 + exact 命中数。"""

    ids: list[uuid.UUID]
    exact_count: int


def _build_rerank_doc(caption: str | None, keywords: list[str] | None, prompt: str | None) -> str:
    """rerank 送入的文档：`caption + " " + " ".join(keywords)`；两者皆空则
    退化用 `prompt` 前 100 字（spec §4.3）。
    """
    head = " ".join(part for part in (caption, " ".join(keywords or [])) if part)
    if head:
        return head
    return (prompt or "")[:100]


async def rerank(
    settings: Settings, *, query: str, docs: list[str], request_timeout: float = RERANK_TIMEOUT
) -> list[float] | None:
    """调用网关精排模型（`settings.search_rerank_model`），返回与 `docs` 等长、
    按输入顺序对齐的 relevance_score 列表。

    任何异常/超时都视为降级信号 → 返回 None，调用方应跳过重排、按候选原序
    返回（spec §4.3：「重排失败/超时 → 跳过重排，按 cand 顺序返回（日志 warn）」）。
    """
    if not docs:
        return []
    if not settings.discovery_enabled or not settings.search_rerank_model:
        return None
    try:
        async with httpx.AsyncClient(
            timeout=request_timeout, proxy=settings.discovery_proxy
        ) as client:
            resp = await client.post(
                f"{settings.discovery_base_url}/rerank",
                headers=settings.discovery_headers,
                json={
                    "model": settings.search_rerank_model,
                    "query": query,
                    "documents": docs,
                },
            )
            resp.raise_for_status()
            results = resp.json()["results"]
    except Exception as exc:  # 降级路径,任何异常都不应炸检索
        logger.warning("search_rerank_failed: %s", exc)
        return None

    scores = [0.0] * len(docs)
    for item in results:
        idx = item["index"]
        if 0 <= idx < len(scores):
            scores[idx] = item["relevance_score"]
    return scores


def _evict_oldest_if_over_capacity() -> None:
    if len(_SEARCH_CACHE) <= SEARCH_CACHE_MAX:
        return
    oldest_key = min(_SEARCH_CACHE, key=lambda k: _SEARCH_CACHE[k][0])
    del _SEARCH_CACHE[oldest_key]


async def search_asset_ids(
    session: AsyncSession,
    settings: Settings,
    *,
    q: str,
    base_where: Sequence[Any],
    filters_key: str = "",
    limit: int = CANDIDATE_LIMIT,
) -> SearchResult:
    """混合检索：exact ILIKE 优先 + pgvector 语义召回 + 重排（spec §4.3）。

    结果按 `(q, filters_key)` 缓存 `SEARCH_CACHE_TTL` 秒——`filters_key` 须由
    调用方把「q/cursor/limit/seed 之外的全部筛选参数」规范化拼接
    （`discover_service._search_filters_key`），否则不同筛选下的搜索会
    互相读到错误缓存。`base_where` 是 `build_feed_base_predicates` 的产出
    （不含 q）——直接喂给以 `Asset` 为主表的 `select(...).where(*base_where)`。
    """
    cache_key = (q, filters_key)
    now = time.monotonic()
    cached = _SEARCH_CACHE.get(cache_key)
    if cached is not None and now - cached[0] < SEARCH_CACHE_TTL:
        return cached[1]

    result = await _search_uncached(session, settings, q=q, base_where=base_where, limit=limit)

    _SEARCH_CACHE[cache_key] = (now, result)
    _evict_oldest_if_over_capacity()
    return result


async def _search_uncached(
    session: AsyncSession, settings: Settings, *, q: str, base_where: Sequence[Any], limit: int
) -> SearchResult:
    exact_ids = await _fetch_exact_ids(session, q=q, base_where=base_where)
    if not settings.discovery_enabled:
        return SearchResult(ids=exact_ids, exact_count=len(exact_ids))
    exact_id_set = set(exact_ids)

    vector_ids = await _fetch_vector_ids(session, settings, q=q, base_where=base_where, limit=limit)
    vector_only_ids = [asset_id for asset_id in vector_ids if asset_id not in exact_id_set]

    candidate_ids = exact_ids + vector_only_ids
    exact_count = len(exact_ids)

    ordered_ids = await _rerank_candidates(
        session, settings, q=q, candidate_ids=candidate_ids, exact_id_set=exact_id_set
    )
    return SearchResult(ids=ordered_ids, exact_count=exact_count)


async def _fetch_exact_ids(
    session: AsyncSession, *, q: str, base_where: Sequence[Any]
) -> list[uuid.UUID]:
    """段①：exact ILIKE 命中，按创建时间新→旧排序（重排/降级路径的确定性原序），
    最多 `EXACT_HIT_LIMIT` 条——超出的更旧命中直接丢弃（不进候选、不计入
    exact_count / total）。"""
    # 显式 join 自己的 generation：谓词引用 Generation.prompt，若只靠调用方在
    # base_where 里传等值条件，漏传即 assets×generations 笛卡尔积（2026-09-03 生产
    # 探针 base_where=[] 跑了 3 分钟）。base_where 里再带一遍等值条件无害。
    stmt = (
        select(Asset.id)
        .join(Generation, Generation.id == Asset.generation_id)
        .where(*base_where, content_match_predicate(q))
        .order_by(Asset.created_at.desc(), Asset.id.asc())
        .limit(EXACT_HIT_LIMIT)
    )
    rows = (await session.execute(stmt)).scalars().all()
    return list(rows)


async def _fetch_vector_ids(
    session: AsyncSession, settings: Settings, *, q: str, base_where: Sequence[Any], limit: int
) -> list[uuid.UUID]:
    """段②：pgvector 余弦召回，按相似度降序，过滤低于 `search_min_similarity` 的结果。

    `embed_query` 失败（网络/上游错误）→ 优雅降级为空列表，调用方只返回
    exact 命中（spec §4.3：「向量化失败 → 退化为 exact only」）。
    """
    try:
        qvec = await embed_query(settings, q)
    except Exception as exc:  # 降级路径，embed 失败不炸检索
        logger.warning("search_embed_failed: %s", exc)
        return []

    sim = (1 - Asset.embedding.cosine_distance(qvec)).label("sim")
    stmt = (
        select(Asset.id, sim)
        .join(Generation, Generation.id == Asset.generation_id)
        .where(*base_where, Asset.embedding.isnot(None))
        .order_by(Asset.embedding.cosine_distance(qvec))
        .limit(limit)
    )
    rows = (await session.execute(stmt)).all()
    return [row.id for row in rows if row.sim >= settings.search_min_similarity]


async def _rerank_candidates(
    session: AsyncSession,
    settings: Settings,
    *,
    q: str,
    candidate_ids: list[uuid.UUID],
    exact_id_set: set[uuid.UUID],
) -> list[uuid.UUID]:
    """段③：对候选池前 `RERANK_HEAD_SIZE` 个调用 rerank，exact 层恒排在前。"""
    head_ids = candidate_ids[:RERANK_HEAD_SIZE]
    tail_ids = candidate_ids[RERANK_HEAD_SIZE:]
    if not head_ids:
        return tail_ids

    docs_by_id = await _load_rerank_docs(session, head_ids)
    docs = [docs_by_id.get(asset_id, "") for asset_id in head_ids]
    scores = await rerank(settings, query=q, docs=docs)
    if scores is None:
        return head_ids + tail_ids

    exact_layer = [
        (asset_id, score)
        for asset_id, score in zip(head_ids, scores, strict=True)
        if asset_id in exact_id_set
    ]
    vector_layer = [
        (asset_id, score)
        for asset_id, score in zip(head_ids, scores, strict=True)
        if asset_id not in exact_id_set
    ]
    exact_layer.sort(key=lambda pair: -pair[1])
    vector_layer.sort(key=lambda pair: -pair[1])
    reranked_head = [asset_id for asset_id, _ in exact_layer] + [
        asset_id for asset_id, _ in vector_layer
    ]
    return reranked_head + tail_ids


async def _load_rerank_docs(session: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    stmt = (
        select(Asset.id, Asset.caption, Asset.keywords, Generation.prompt)
        .join(Generation, Generation.id == Asset.generation_id)
        .where(Asset.id.in_(ids))
    )
    rows = (await session.execute(stmt)).all()
    return {row.id: _build_rerank_doc(row.caption, row.keywords, row.prompt) for row in rows}
