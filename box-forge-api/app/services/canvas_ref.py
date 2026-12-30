"""作品来源「来自画布」（spec §5.5 / §8、计划 C18；第 4 批 E8 / 计划 C44）。

按生成批量查它来自哪张画布的哪个节点，以及当前查看者能不能打开：归属人打开编辑页（openable），
能只读查看的管理员打开只读页（readonly_openable）。生成 id 列表作为单个数组参数（仓库红线）；
节点是否还在用 JSONB 运算在库里判断，不把画布文档读出来。画布总开关关闭时画布接口一律 404，
这里不产出任何来源（来源行不给打不开的入口）。
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from typing import Literal

from sqlalchemy import Boolean, any_, select, type_coerce
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.eligibility import OwnerFacts, can_view_readonly, canvas_access_allowed
from app.canvas.sql_arrays import uuid_array
from app.models import Canvas, CanvasNodeRun, Generation, User
from app.schemas.asset import CanvasRefOut
from app.settings import Settings

Reason = Literal["no_access", "canvas_deleted", "node_deleted"]


def _reason(*, visible: bool, canvas_deleted: bool, node_alive: bool) -> Reason | None:
    """看不了的人一律「没有权限」（不透露画布是否已删）；
    归属人与范围内管理员：画布已删 > 节点已删。
    """
    if not visible:
        return "no_access"
    if canvas_deleted:
        return "canvas_deleted"
    if not node_alive:
        return "node_deleted"
    return None


async def load_canvas_refs(
    session: AsyncSession,
    *,
    viewer: User | None,
    generation_ids: Iterable[uuid.UUID | None],
    settings: Settings,
) -> dict[uuid.UUID, CanvasRefOut]:
    ids = {g for g in generation_ids if g is not None}
    if not settings.canvas_enabled or not ids:
        return {}
    node_alive = (
        type_coerce(Canvas.snapshot, JSONB)
        .op("->", return_type=JSONB)("nodes")
        .op("?", return_type=Boolean)(CanvasNodeRun.node_id)
    )
    rows = (
        await session.execute(
            select(
                Generation.id.label("generation_id"),
                Canvas.id.label("canvas_id"),
                Canvas.title,
                Canvas.owner_user_id,
                Canvas.deleted_at,
                User.status.label("owner_status"),
                User.primary_team_id.label("owner_primary_team_id"),
                CanvasNodeRun.node_id,
                CanvasNodeRun.node_name,
                node_alive.label("node_alive"),
            )
            .join(CanvasNodeRun, CanvasNodeRun.id == Generation.canvas_node_run_id)
            .join(Canvas, Canvas.id == CanvasNodeRun.canvas_id)
            .join(User, User.id == Canvas.owner_user_id)
            .where(Generation.id == any_(uuid_array(ids)))
        )
    ).all()
    viewer_allowed = (
        viewer is not None
        and any(row.owner_user_id == viewer.id for row in rows)
        and await canvas_access_allowed(session, viewer, settings)
    )
    out: dict[uuid.UUID, CanvasRefOut] = {}
    for r in rows:
        is_own = viewer is not None and r.owner_user_id == viewer.id
        readonly_ok = (
            viewer is not None
            and not is_own
            and can_view_readonly(
                viewer, OwnerFacts(r.owner_user_id, r.owner_status, r.owner_primary_team_id)
            )
        )
        reason = _reason(
            visible=(is_own and viewer_allowed) or readonly_ok,
            canvas_deleted=r.deleted_at is not None,
            node_alive=bool(r.node_alive),
        )
        out[r.generation_id] = CanvasRefOut(
            canvas_id=r.canvas_id,
            canvas_title=r.title,
            node_id=r.node_id,
            node_name=r.node_name,
            is_own=is_own,
            openable=is_own and viewer_allowed and reason is None,
            readonly_openable=readonly_ok and reason is None,
            unavailable_reason=reason,
        )
    return out
