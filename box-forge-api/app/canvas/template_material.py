"""发布模版要公开的东西（第 4 批 spec §5.2 / §5.3 第 4 步、E2 / E3，计划 C32 / D30 / D39）。

输入素材：上传 / 资源库节点与生成节点的附件，只认画布归属人本人、未删除的。示例结果：每个生成节点
最近一次可用结果的第一个产出，且「与当前设置一致」（状态投影口径的 stale 为假）——判断前读上游
正文（同运行前检查，并发上限 8）。
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.assets import CANVAS_MEDIA, NAME_EXCERPT, excerpt_text, text_excerpt_of
from app.canvas.context import generate_node_ids, load_context
from app.canvas.evaluate import Evaluator
from app.canvas.preflight import load_upstream_texts
from app.canvas.results import RUN_GENERATION_STATUSES, latest_result_records
from app.canvas.sql_arrays import uuid_array
from app.canvas.template_publish import assets_digest, input_asset_ids
from app.infra.object_storage import ObjectStorage
from app.models import Asset, Canvas, Generation, User
from app.schemas.canvas_templates import SkipReason
from app.settings import Settings

NAME_MAX = 64


@dataclass(frozen=True)
class SourceAsset:
    id: str
    media: str
    source: str
    mime_type: str
    size_bytes: int
    width: int | None
    height: int | None
    duration_seconds: float | None
    storage_key: str
    thumbnail_storage_key: str | None
    card_preview_storage_key: str | None
    name: str
    text_excerpt: str | None
    generation_id: uuid.UUID | None = None


@dataclass(frozen=True)
class ExampleSource:
    node_id: str
    asset_id: str
    media: str
    generated_at: datetime


@dataclass(frozen=True)
class SkippedResult:
    node_id: str
    name: str
    reason: SkipReason


@dataclass(frozen=True)
class PublishMaterial:
    inputs: list[str]
    examples: dict[str, ExampleSource]
    skipped: list[SkippedResult]
    assets: dict[str, SourceAsset]
    digest: str


async def load_source_assets(
    session: AsyncSession, *, owner_id: uuid.UUID, ids: Iterable[str]
) -> dict[str, SourceAsset]:
    """归属是 owner_id、未删除、画布能用的媒体；查不到的（含畸形 id）不在结果里。"""
    parsed: list[uuid.UUID] = []
    for raw in dict.fromkeys(ids):
        try:
            parsed.append(uuid.UUID(raw))
        except ValueError:
            continue
    if not parsed:
        return {}
    rows = (
        await session.execute(
            select(
                Asset.id,
                Asset.kind,
                Asset.source,
                Asset.mime_type,
                Asset.size_bytes,
                Asset.width,
                Asset.height,
                Asset.duration_seconds,
                Asset.storage_key,
                Asset.thumbnail_storage_key,
                Asset.card_preview_storage_key,
                Asset.extra_metadata,
                Asset.generation_id,
                Generation.prompt,
            )
            .outerjoin(Generation, Generation.id == Asset.generation_id)
            .where(
                Asset.id == any_(uuid_array(parsed)),
                Asset.owner_user_id == owner_id,
                Asset.deleted_at.is_(None),
                Asset.kind.in_(sorted(CANVAS_MEDIA)),
            )
        )
    ).all()
    out: dict[str, SourceAsset] = {}
    for r in rows:
        if r.source == "upload":
            name = os.path.basename(r.storage_key)[:NAME_MAX] or "素材"
        else:
            name = excerpt_text(r.prompt, NAME_EXCERPT) or "作品"
        out[str(r.id)] = SourceAsset(
            id=str(r.id),
            media=r.kind,
            source=r.source,
            mime_type=r.mime_type,
            size_bytes=int(r.size_bytes),
            width=r.width,
            height=r.height,
            duration_seconds=float(r.duration_seconds) if r.duration_seconds is not None else None,
            storage_key=r.storage_key,
            thumbnail_storage_key=r.thumbnail_storage_key,
            card_preview_storage_key=r.card_preview_storage_key,
            name=name,
            text_excerpt=text_excerpt_of(r.kind, r.extra_metadata),
            generation_id=r.generation_id,
        )
    return out


async def judge_examples(
    session: AsyncSession,
    settings: Settings,
    storage: ObjectStorage,
    *,
    canvas: Canvas,
    owner: User,
) -> tuple[dict[str, ExampleSource], list[SkippedResult]]:
    """E3：带「与当前设置一致」的结果；不一致的分两种原因（指纹算不出来 = 现在不能生成）。"""
    snapshot = canvas.snapshot
    node_ids = generate_node_ids(snapshot)
    if not node_ids:
        return {}, []
    # 结果记录只读一次：一致性判断（ctx.results）与示例取用对上同一次运行，读完后节点又跑完
    # 一次也不会错配（确认发布时整套重算并比对摘要）
    records = await latest_result_records(
        session, canvas.id, node_ids, generation_statuses=RUN_GENERATION_STATUSES
    )
    ctx = await load_context(
        session,
        settings,
        canvas_id=canvas.id,
        owner=owner,
        snapshot=snapshot,
        results={entry.record.node_id: entry.result for entry in records},
    )
    first = Evaluator(ctx)
    await load_upstream_texts(
        ctx,
        session,
        settings,
        storage,
        [a for n in node_ids for a in first.evaluate(n).text_assets],
    )
    evaluator = Evaluator(ctx)
    nodes = snapshot.get("nodes") if isinstance(snapshot, dict) else None
    examples: dict[str, ExampleSource] = {}
    skipped: list[SkippedResult] = []
    for entry in records:
        result = entry.result
        if not result.usable or not result.outputs or result.output_kind is None:
            continue
        node_id = entry.record.node_id
        if evaluator.is_stale(node_id):
            node = nodes.get(node_id) if isinstance(nodes, dict) else None
            name = str(node.get("name") or "") if isinstance(node, dict) else ""
            reason: SkipReason = (
                "cannot_generate" if evaluator.evaluate(node_id).fingerprint is None else "changed"
            )
            skipped.append(SkippedResult(node_id, name, reason))
            continue
        record = entry.record
        examples[node_id] = ExampleSource(
            node_id=node_id,
            asset_id=result.outputs[0],
            media=result.output_kind,
            generated_at=record.finished_at or record.created_at,
        )
    order = {node_id: index for index, node_id in enumerate(node_ids)}
    skipped.sort(key=lambda item: order.get(item.node_id, len(order)))
    return examples, skipped


async def collect_material(
    session: AsyncSession,
    settings: Settings,
    storage: ObjectStorage,
    *,
    canvas: Canvas,
    owner: User,
) -> PublishMaterial:
    """发布预览与确认各跑一次（spec §14）。"""
    examples, skipped = await judge_examples(session, settings, storage, canvas=canvas, owner=owner)
    wanted = input_asset_ids(canvas.snapshot)
    assets = await load_source_assets(
        session,
        owner_id=canvas.owner_user_id,
        ids=[*wanted, *(example.asset_id for example in examples.values())],
    )
    inputs = [asset_id for asset_id in wanted if asset_id in assets]
    kept = {node_id: ex for node_id, ex in examples.items() if ex.asset_id in assets}
    digest = assets_digest(inputs, {node_id: ex.asset_id for node_id, ex in kept.items()})
    return PublishMaterial(
        inputs=inputs, examples=kept, skipped=skipped, assets=assets, digest=digest
    )
