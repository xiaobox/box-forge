"""画布运行的 arq 任务（spec §7.4 / §7.7）：推进一次运行；兜底扫描。"""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

from app.canvas.executor import advance_run
from app.canvas.wake import sweep_active_runs
from app.settings import get_settings


async def advance_canvas_run(ctx: dict[str, Any], run_id: str) -> dict[str, str]:
    status = await advance_run(
        engine=ctx["_engine"],
        session_factory=ctx["session_factory"],
        settings=get_settings(),
        registry=ctx["registry"],
        storage=ctx["storage"],
        bus=ctx["event_bus"],
        arq_pool=ctx["arq_pool"],
        gate=ctx["canvas_advance_gate"],
        run_id=uuid.UUID(run_id),
    )
    return {"status": status}


def sweep_schedule(seconds: int) -> dict[str, Any]:
    """兜底扫描周期 → arq cron 的时间字段：满一分钟按分钟走（每分钟第 45 秒），不足一分钟按秒走。"""
    if seconds >= 60:
        return {"minute": set(range(0, 60, max(1, seconds // 60))), "second": 45}
    return {"second": set(range(0, 60, seconds))}


async def sweep_canvas_runs(ctx: dict[str, Any]) -> dict[str, int]:
    """兜底：对所有 running / stopping 的运行各推进一次（幂等），覆盖卡死扫描标 cancelled、
    入队失败直接写 failed 这两类不发事件的终态，以及任何漏掉的唤醒（spec §7.7）。"""
    # 扫描推进两个扫描周期内有效：只给一个周期时，队列积压稳定在约一个周期就会让每一份都恰好
    # 在开始前过期，兜底一直不起作用；两个周期容得下这种抖动，每个运行同时挂着的扫描推进
    # 也只到约 3 份。积压持续超过两个周期时扫描推进仍会作废，等积压回落恢复（唤醒不受影响）
    interval = timedelta(seconds=get_settings().canvas_sweep_interval_seconds)
    count = await sweep_active_runs(
        session_factory=ctx["session_factory"], arq_pool=ctx["arq_pool"], expires=2 * interval
    )
    return {"enqueued": count}
