"""画布节点评估的上下文（计划 C7 / C8 / D3）：文档 + 模型（平台已启用 / 归属人可用）+ 素材事实 +
各生成节点最近结果 + 按需读入的文本正文。运行前检查、执行器、状态投影共用这一份加载。"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.plan import generate_nodes
from app.canvas.results import NodeResult, latest_results
from app.canvas.rules import asset_ids_in_snapshot
from app.canvas.sql_arrays import uuid_array
from app.infra.object_storage import ObjectStorage
from app.models import Asset, User
from app.services.asset_service import AssetService
from app.services.model_visibility import build_enabled_models, visible_models
from app.settings import Settings

# 读上游文本作品正文时，同时进行的对象存储读取上限
UPSTREAM_TEXT_READ_CONCURRENCY = 8


@dataclass(frozen=True)
class AssetInfo:
    id: str
    kind: str
    usable: bool
    storage_key: str
    duration: float | None
    width: int | None
    height: int | None
    text_sha256: str | None


@dataclass
class EvalContext:
    canvas_id: uuid.UUID
    owner: User
    snapshot: Mapping[str, Any]
    enabled: dict[str, dict[str, Any]]
    visible_ids: frozenset[str]
    assets: dict[str, AssetInfo]
    results: dict[str, NodeResult]
    texts: dict[str, str] = field(default_factory=dict)


async def model_tables(
    session: AsyncSession, settings: Settings, user: User
) -> tuple[dict[str, dict[str, Any]], frozenset[str]]:
    """判断生成节点模型问题用的两张表：平台可用模型（按 id）与这个人能用的模型 id 集。
    画布评估与模版详情（第 4 批 spec §6.2）共用这一处，口径不会分叉。"""
    enabled = {str(m["model_id"]): m for m in build_enabled_models(settings)}
    visible = frozenset(str(m["model_id"]) for m in await visible_models(session, settings, user))
    return enabled, visible


def generate_node_ids(snapshot: Mapping[str, Any]) -> list[str]:
    """文档里全部生成节点的 id（按文档里节点的顺序）。"""
    return list(generate_nodes(snapshot))


async def _asset_infos(
    session: AsyncSession, owner_id: uuid.UUID, ids: set[str]
) -> dict[str, AssetInfo]:
    """素材事实：归属人本人的、未删的才 usable；查不到的 id 不在结果里。"""
    if not ids:
        return {}
    rows = (
        await session.execute(
            select(
                Asset.id,
                Asset.kind,
                Asset.owner_user_id,
                Asset.deleted_at,
                Asset.storage_key,
                Asset.duration_seconds,
                Asset.width,
                Asset.height,
                Asset.extra_metadata,
            ).where(Asset.id == any_(uuid_array(uuid.UUID(i) for i in ids)))
        )
    ).all()
    out: dict[str, AssetInfo] = {}
    for r in rows:
        metadata = r.extra_metadata if isinstance(r.extra_metadata, dict) else {}
        sha = metadata.get("content_sha256")
        out[str(r.id)] = AssetInfo(
            id=str(r.id),
            kind=r.kind,
            usable=r.owner_user_id == owner_id and r.deleted_at is None,
            storage_key=r.storage_key,
            duration=float(r.duration_seconds) if r.duration_seconds is not None else None,
            width=r.width,
            height=r.height,
            text_sha256=sha if r.kind == "text" and isinstance(sha, str) else None,
        )
    return out


async def load_context(
    session: AsyncSession,
    settings: Settings,
    *,
    canvas_id: uuid.UUID,
    owner: User,
    snapshot: Mapping[str, Any],
    results: Mapping[str, NodeResult] | None = None,
) -> EvalContext:
    """results：调用方已读好的每节点最近结果（latest_results 同一口径），要让判断与后续取用
    对上同一次读取时传入；不传就在这里读。"""
    enabled, visible = await model_tables(session, settings, owner)
    if results is None:
        results = await latest_results(session, canvas_id, generate_node_ids(snapshot))
    ids = asset_ids_in_snapshot(snapshot) | {a for r in results.values() for a in r.outputs}
    assets = await _asset_infos(session, owner.id, ids)
    return EvalContext(
        canvas_id=canvas_id,
        owner=owner,
        snapshot=snapshot,
        enabled=enabled,
        visible_ids=visible,
        assets=assets,
        results=dict(results),
    )


async def load_texts(
    ctx: EvalContext,
    session: AsyncSession,
    settings: Settings,
    storage: ObjectStorage,
    asset_ids: Iterable[str],
) -> dict[str, Exception]:
    """文本作品正文，读到的放进 ctx.texts，返回读失败的 {素材 id: 异常}。

    数据库这一步一次批量查询（AssetService.readable_text_storage_keys，与 get_text_content 同一组
    条件与 can_view_text_asset），读不到的（无权、不存在、已删、非文本、畸形 id）不放进 ctx.texts；
    已在 ctx.texts 的不再读。对象存储读取并发进行，同时最多 UPSTREAM_TEXT_READ_CONCURRENCY 个；
    单个读失败（对象丢失、存储故障、网络超时）不打断其他读取，记进返回值，由调用方决定怎么提示。
    数据库错误与取消照常向上抛。
    can_view_text_asset 比素材可用宽（管理员能读别人的文本作品），所以调用方只应传
    ctx.assets 里 usable 为真的素材 id，或 usable 结果的产出。"""
    wanted: dict[str, uuid.UUID] = {}
    for asset_id in asset_ids:
        if asset_id in ctx.texts or asset_id in wanted:
            continue
        try:
            wanted[asset_id] = uuid.UUID(asset_id)
        except ValueError:
            continue
    if not wanted:
        return {}
    keys = await AssetService(session, settings, storage).readable_text_storage_keys(
        asset_ids=wanted.values(), viewer=ctx.owner
    )
    todo = [(asset_id, keys[parsed]) for asset_id, parsed in wanted.items() if parsed in keys]
    gate = asyncio.Semaphore(UPSTREAM_TEXT_READ_CONCURRENCY)

    async def read(key: str) -> bytes | Exception:
        async with gate:
            try:
                return await storage.get_object_bytes(key)
            except Exception as exc:  # 只接住这一段的存储错误；取消（BaseException）照常传播
                return exc

    outcomes = await asyncio.gather(*(read(key) for _, key in todo))
    failures: dict[str, Exception] = {}
    for (asset_id, _), outcome in zip(todo, outcomes, strict=True):
        if isinstance(outcome, Exception):
            failures[asset_id] = outcome
        else:
            ctx.texts[asset_id] = outcome.decode("utf-8", errors="replace")
    return failures
