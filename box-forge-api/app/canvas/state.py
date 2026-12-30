"""状态投影（spec §7.9、计划 C7）：每个生成节点最近一次运行的状态 + 最近一次可用结果 +
是否过期 / 作品已删 / 模型问题。模型问题按画布归属人的权限算
（只读查看的管理员看到的也是归属人的）。"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.context import generate_node_ids, load_context
from app.canvas.evaluate import Evaluator
from app.canvas.results import latest_node_runs
from app.canvas.run_errors import GENERATION_FAILED_CODE
from app.canvas.runs import find_active_run
from app.models import Canvas, CanvasNodeRun, User
from app.schemas.canvas_runs import (
    CanvasNodeErrorOut,
    CanvasNodeStateOut,
    CanvasRunOut,
    CanvasStateOut,
)
from app.settings import Settings

NODE_STATUS: dict[str, str] = {
    "pending": "running",
    "submitted": "running",
    "waiting": "waiting",
    "succeeded": "succeeded",
    "failed": "failed",
    "skipped": "skipped",
    "stopped": "stopped",
    "reused": "reused",
}


def _error_of(record: CanvasNodeRun | None) -> CanvasNodeErrorOut | None:
    """失败：总有原因（没有码时按「生成失败」）；已跳过：有码才给（写明是哪个上游，计划 C15）。"""
    if record is None:
        return None
    if record.status == "failed":
        return CanvasNodeErrorOut(
            code=record.error_code or GENERATION_FAILED_CODE, message=record.error_message or ""
        )
    if record.status == "skipped" and record.error_code:
        return CanvasNodeErrorOut(code=record.error_code, message=record.error_message or "")
    return None


async def canvas_state(
    session: AsyncSession, settings: Settings, *, canvas: Canvas, owner: User
) -> CanvasStateOut:
    """投影在运行进行中随时会被读（前端连上事件流后重读一次，运行事件不补放）；画布、运行批次、
    节点运行、结果分几条查询读，读到一半时执行器提交的变化不能只被其中几条看到。所以调用方要先
    app.infra.db.restart_as_repeatable_read 再读画布，整份投影才出自同一份快照。"""
    active = await find_active_run(session, canvas.id)
    ctx = await load_context(
        session, settings, canvas_id=canvas.id, owner=owner, snapshot=canvas.snapshot
    )
    node_ids = generate_node_ids(canvas.snapshot)
    latest = await latest_node_runs(session, canvas.id, node_ids)
    evaluator = Evaluator(ctx)
    nodes: dict[str, CanvasNodeStateOut] = {}
    for node_id in node_ids:
        record = latest.get(node_id)
        result = ctx.results.get(node_id)
        usable = result is not None and result.usable
        nodes[node_id] = CanvasNodeStateOut(
            status=NODE_STATUS.get(record.status, "idle") if record is not None else "idle",
            node_run_id=record.id if record is not None else None,
            run_id=record.run_id if record is not None else None,
            attempt=record.attempt if record is not None else None,
            generation_id=record.generation_id if record is not None else None,
            started_at=record.submitted_at if record is not None else None,
            output_asset_ids=list(result.outputs) if usable and result is not None else [],
            output_media=result.output_kind if usable and result is not None else None,
            error=_error_of(record),
            stale=evaluator.is_stale(node_id),
            output_missing=result is not None and not result.usable,
            model_issue=evaluator.evaluate(node_id).model.issue,
        )
    return CanvasStateOut(
        active_run=CanvasRunOut.model_validate(active) if active is not None else None,
        nodes=nodes,
    )
