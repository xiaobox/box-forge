"""画布执行器的模块级函数（从 executor.py 拆出，第 2 批终审 M-5）：锁与任务 id 的键、节点运行的
状态写法、按生成同步已提交的节点、能否沿用、记下的实际请求。"""

from __future__ import annotations

import hashlib
import uuid
from typing import Any

from sqlalchemy import Row

from app.canvas.evaluate import NodeEvaluation
from app.canvas.problems import GENERIC_REQUEST, Problem
from app.canvas.results import RUN_GENERATION_STATUSES, NodeResult
from app.canvas.run_errors import EXECUTOR_ERRORS, GENERATION_FAILED_CODE
from app.models import CanvasNodeRun
from app.models.base import _utcnow

_NODE_FINISHED = frozenset({"succeeded", "failed", "stopped", "reused", "skipped"})
_GEN_BAD = frozenset({"failed", "cancelled"})


def lock_key(run_id: uuid.UUID) -> int:
    """advisory lock 的键：运行 id 前 8 字节的有符号大端整数。"""
    return int.from_bytes(run_id.bytes[:8], "big", signed=True)


def user_lock_key(user_id: uuid.UUID) -> int:
    """用户级在途名额锁的键（计划 C21）：与运行锁（运行 id 前 8 字节）错开命名空间。"""
    digest = hashlib.sha256(b"canvas-user:" + user_id.bytes).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def run_generation_job_id(generation_id: uuid.UUID) -> str:
    """画布提交的生成入队用的固定任务 id：崩溃后接管时补入队，已入过队的会被 arq 去重。"""
    return f"canvas-run-generation:{generation_id}"


def _to(node_run: CanvasNodeRun, status: str) -> None:
    node_run.status = status
    if status in _NODE_FINISHED:
        node_run.finished_at = _utcnow()


def _set_error(node_run: CanvasNodeRun, code: str, message: str) -> None:
    """记下错误码与说明，按列宽截断（码 32、说明 512；第 2 批终审 M-8）。"""
    node_run.error_code = code[:32]
    node_run.error_message = message[:512]


def _fail(node_run: CanvasNodeRun, code: str, message: str) -> None:
    _set_error(node_run, code, message)
    _to(node_run, "failed")


def _fail_own(node_run: CanvasNodeRun, code: str) -> None:
    """执行器自己的失败：执行器的码与中文说明。"""
    _fail(node_run, code, EXECUTOR_ERRORS[code])


def _fail_with(node_run: CanvasNodeRun, problem: Problem | None) -> None:
    if problem is None:
        _fail(node_run, "request_invalid", GENERIC_REQUEST)
    else:
        _fail(node_run, problem.code, problem.message)


def _apply_generation(node_run: CanvasNodeRun, gen: Row[Any] | None) -> None:
    """按生成的状态推进已提交的节点；生成还没结束则不动。

    失败时与生成页同口径记生成的错误码与原文：前端按码 + 原文映射成中文
    （errorLabels.getErrorMeta），原文不直接显示。"""
    if gen is None:
        _fail_own(node_run, GENERATION_FAILED_CODE)
    elif gen.status in RUN_GENERATION_STATUSES and gen.output_asset_ids:
        _to(node_run, "succeeded")
    elif gen.status in RUN_GENERATION_STATUSES or gen.status in _GEN_BAD:
        _fail(
            node_run,
            gen.error_code or GENERATION_FAILED_CODE,
            gen.error_message or EXECUTOR_ERRORS[GENERATION_FAILED_CODE],
        )


def _reusable(result: NodeResult | None, fingerprint: str | None) -> bool:
    """最近一次结果仍可用且输入指纹相同：沿用（只有可用结果的指纹能参与比较）。"""
    return (
        result is not None
        and result.usable
        and fingerprint is not None
        and result.fingerprint == fingerprint
    )


def _generation_request(gen: Row[Any]) -> dict[str, Any]:
    """生成行上实际发出的请求（与 CanvasRequest.to_dict 同形）。"""
    return {
        "kind": gen.kind,
        "model_id": gen.model_id,
        "prompt": gen.prompt,
        "params": gen.params,
        "input_asset_ids": [str(i) for i in gen.input_asset_ids or []],
    }


def _resolved(ev: NodeEvaluation) -> dict[str, Any]:
    """节点运行记下的实际请求：组装好的请求 + 模式 + 按角色的素材。"""
    request = ev.request.to_dict() if ev.request is not None else {}
    mode = ev.model.mode.mode if ev.model.mode is not None else None
    media = {role: list(ids) for role, ids in ev.media.items()}
    return {**request, "mode": mode, "media": media}
