"""画布节点的运行记录与结果（spec §7.6 / §7.9）：每个节点最近一次运行、
最近一次成功结果及其是否仍可用。画布状态投影 / 运行与复制画布共用同一份「是否仍可用」判定。"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import Select, any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.sql_arrays import text_array, uuid_array
from app.models import Asset, CanvasNodeRun, Generation

USABLE_STATUSES: tuple[str, ...] = ("succeeded", "reused")
# 结果对应的生成处于哪些状态才算仍可用：画布状态投影与运行接受 partial（执行器同步节点结果也用
# 这一份；画布恒 n=1，实际不会出现）；复制画布只认 succeeded。
RUN_GENERATION_STATUSES: frozenset[str] = frozenset({"succeeded", "partial"})
COPY_GENERATION_STATUSES: frozenset[str] = frozenset({"succeeded"})


@dataclass(frozen=True)
class NodeResult:
    """节点最近一次 succeeded / reused 结果的投影。

    只有 usable 为真时，outputs 与 text_sha256 才能当作下游输入、进指纹；不可用时 outputs 恒为 ()，
    output_kind / text_sha256 仍按原产出给出（只供状态投影显示），不能拿来算指纹。"""

    node_run_id: uuid.UUID
    generation_id: uuid.UUID | None
    fingerprint: str | None
    usable: bool
    outputs: tuple[str, ...]
    output_kind: str | None
    text_sha256: str | None


@dataclass(frozen=True)
class ResultRecord:
    """最近一次 succeeded / reused 的节点运行行，与按它算出的结果。"""

    record: CanvasNodeRun
    result: NodeResult


def _latest_query(canvas_id: uuid.UUID, node_ids: set[str]) -> Select[tuple[CanvasNodeRun]]:
    return (
        select(CanvasNodeRun)
        .where(
            CanvasNodeRun.canvas_id == canvas_id,
            CanvasNodeRun.node_id == any_(text_array(node_ids)),
        )
        .order_by(CanvasNodeRun.node_id, CanvasNodeRun.created_at.desc(), CanvasNodeRun.id.desc())
        .distinct(CanvasNodeRun.node_id)
    )


async def latest_node_runs(
    session: AsyncSession, canvas_id: uuid.UUID, node_ids: Iterable[str]
) -> dict[str, CanvasNodeRun]:
    """每个节点最近一次节点运行（任何状态）；没有运行记录的节点不在结果里。"""
    ids = set(node_ids)
    if not ids:
        return {}
    rows = await session.scalars(_latest_query(canvas_id, ids))
    return {row.node_id: row for row in rows}


async def _generations(session: AsyncSession, gen_ids: set[uuid.UUID]) -> dict[uuid.UUID, Any]:
    if not gen_ids:
        return {}
    rows = await session.execute(
        select(
            Generation.id, Generation.status, Generation.deleted_at, Generation.output_asset_ids
        ).where(Generation.id == any_(uuid_array(gen_ids)))
    )
    return {row.id: row for row in rows.all()}


async def _output_assets(session: AsyncSession, asset_ids: set[uuid.UUID]) -> dict[str, Any]:
    if not asset_ids:
        return {}
    rows = await session.execute(
        select(Asset.id, Asset.kind, Asset.deleted_at, Asset.extra_metadata).where(
            Asset.id == any_(uuid_array(asset_ids))
        )
    )
    return {str(row.id): row for row in rows.all()}


async def latest_result_records(
    session: AsyncSession,
    canvas_id: uuid.UUID,
    node_ids: Iterable[str],
    *,
    generation_statuses: frozenset[str],
) -> list[ResultRecord]:
    """每个节点最近一次 succeeded / reused 的节点运行及其结果，按节点 id 排序。

    带生成、生成存在且未删、生成状态在 generation_statuses 里、产出非空且全部未删，才算可用；
    最近一条不可用时不回退拿更早的。"""
    ids = set(node_ids)
    if not ids:
        return []
    latest = list(
        await session.scalars(
            _latest_query(canvas_id, ids).where(CanvasNodeRun.status.in_(USABLE_STATUSES))
        )
    )
    generations = await _generations(
        session, {r.generation_id for r in latest if r.generation_id is not None}
    )
    assets = await _output_assets(
        session, {a for g in generations.values() for a in (g.output_asset_ids or [])}
    )
    out: list[ResultRecord] = []
    for record in latest:
        gen = generations.get(record.generation_id) if record.generation_id else None
        outputs = [str(a) for a in (gen.output_asset_ids or [])] if gen else []
        alive = bool(outputs) and all(a in assets and assets[a].deleted_at is None for a in outputs)
        usable = bool(
            gen is not None
            and gen.deleted_at is None
            and gen.status in generation_statuses
            and alive
        )
        first = assets.get(outputs[0]) if outputs else None
        metadata = (
            first.extra_metadata
            if first is not None and isinstance(first.extra_metadata, dict)
            else {}
        )
        sha = metadata.get("content_sha256") if first is not None and first.kind == "text" else None
        result = NodeResult(
            node_run_id=record.id,
            generation_id=record.generation_id,
            fingerprint=record.input_fingerprint,
            usable=usable,
            outputs=tuple(outputs) if usable else (),
            output_kind=first.kind if first is not None else None,
            text_sha256=sha if isinstance(sha, str) else None,
        )
        out.append(ResultRecord(record=record, result=result))
    return out


async def latest_results(
    session: AsyncSession, canvas_id: uuid.UUID, node_ids: Iterable[str]
) -> dict[str, NodeResult]:
    """画布口径的每节点最近结果（生成 partial 也算可用），见 latest_result_records。"""
    records = await latest_result_records(
        session, canvas_id, node_ids, generation_statuses=RUN_GENERATION_STATUSES
    )
    return {r.record.node_id: r.result for r in records}
