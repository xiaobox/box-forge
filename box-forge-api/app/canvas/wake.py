"""唤醒画布运行（spec §7.7）：生成结束时唤醒所属运行；名额释放时唤醒该用户排队中的运行；兜底扫描。

推进任务不用固定任务 id：arq 在结果保留期内会拒绝同 id 入队，固定 id 会把合法的唤醒静默吞掉。
重复入队是安全的：同一运行的推进按 advisory lock 串行（拿不到锁的延后重入队），每一步状态转换
都带条件，已结束的运行直接跳过，重复推进只会是空转。"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import select

from app.canvas.runs import ACTIVE_RUN_STATUSES
from app.models import CanvasNodeRun, CanvasRun, Generation

log = logging.getLogger(__name__)

# 兜底扫描同一秒给所有进行中的运行入队；第 i 个延后 i × 0.25 秒（封顶半个周期），峰值摊开，
# 等信号量的推进不在同一刻占满 worker 的任务位（R-2）
SWEEP_SPREAD_SECONDS = 0.25


async def _enqueue(
    arq_pool: Any,
    run_ids: list[uuid.UUID],
    *,
    expires: timedelta | None = None,
    spread: timedelta | None = None,
) -> list[uuid.UUID]:
    """spread 为空（唤醒）时立即入队；给了 spread（兜底扫描）时第 i 个延后
    min(i × SWEEP_SPREAD_SECONDS, spread)。"""
    woke: list[uuid.UUID] = []
    for index, run_id in enumerate(run_ids):
        defer: dict[str, timedelta] = {}
        if spread is not None:
            defer["_defer_by"] = min(timedelta(seconds=index * SWEEP_SPREAD_SECONDS), spread)
        try:
            await arq_pool.enqueue_job("advance_canvas_run", str(run_id), _expires=expires, **defer)
            woke.append(run_id)
        except Exception as exc:  # 一条入队失败不影响其余；兜底扫描会接上
            log.warning(
                "canvas wake enqueue failed run=%s err_type=%s err=%s",
                run_id,
                type(exc).__name__,
                exc,
            )
    return woke


async def wake_after_generation(
    *, session_factory: Any, arq_pool: Any, generation_id: uuid.UUID
) -> list[uuid.UUID]:
    """生成结束：唤醒它所属的运行（仍在进行中的），以及同一用户所有含排队节点的进行中运行
    （这条生成腾出了在途名额）；返回入队了推进的运行 id。"""
    async with session_factory() as session:
        row = (
            await session.execute(
                select(Generation.user_id, Generation.canvas_node_run_id).where(
                    Generation.id == generation_id
                )
            )
        ).one_or_none()
        if row is None:
            return []
        run_ids: set[uuid.UUID] = set()
        if row.canvas_node_run_id is not None:
            owning = await session.scalar(
                select(CanvasRun.id)
                .join(CanvasNodeRun, CanvasNodeRun.run_id == CanvasRun.id)
                .where(
                    CanvasNodeRun.id == row.canvas_node_run_id,
                    CanvasRun.status.in_(ACTIVE_RUN_STATUSES),
                )
            )
            if owning is not None:
                run_ids.add(owning)
        waiting = await session.scalars(
            select(CanvasRun.id)
            .join(CanvasNodeRun, CanvasNodeRun.run_id == CanvasRun.id)
            .where(
                CanvasRun.owner_user_id == row.user_id,
                CanvasRun.status.in_(ACTIVE_RUN_STATUSES),
                CanvasNodeRun.status == "waiting",
            )
            .distinct()
        )
        run_ids.update(waiting)
    return await _enqueue(arq_pool, sorted(run_ids, key=str))


async def sweep_active_runs(*, session_factory: Any, arq_pool: Any, expires: timedelta) -> int:
    """兜底：所有进行中（运行中 / 停止中）的运行各入队一次推进；返回入队数。

    expires：扫描入队的推进过了这段时间还没开始就作废（之后的扫描会补一份新的），队列积压时
    每个运行挂着的扫描推进份数因此有上限，不会积压几分钟就堆几份。唤醒入队的推进不设过期
    （没有下一份来替它）。expires 是两个扫描周期，入队摊开封顶半个周期（expires / 4）。"""
    async with session_factory() as session:
        run_ids = list(
            await session.scalars(
                select(CanvasRun.id).where(CanvasRun.status.in_(ACTIVE_RUN_STATUSES))
            )
        )
    return len(await _enqueue(arq_pool, run_ids, expires=expires, spread=expires / 4))
