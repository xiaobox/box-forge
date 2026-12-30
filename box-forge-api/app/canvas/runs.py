"""画布运行（spec §5.4 / §7.1 / §7.4 停止、K-4、D5）：单节点运行与运行全部的创建、停止、
运行事件推送。推进（提交生成、同步结果、排队、收尾）在执行器 app/canvas/executor.py。"""

from __future__ import annotations

import copy
import logging
import uuid
from collections.abc import Awaitable, Callable

from arq.connections import ArqRedis
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.preflight import PreflightAllResult, preflight_all, preflight_node
from app.canvas.problems import Problem
from app.canvas.service import CanvasService, canvas_channel
from app.infra.object_storage import ObjectStorage
from app.models import Canvas, CanvasNodeRun, CanvasRun, User
from app.models.base import _utcnow
from app.observability.events import Event, EventBus
from app.providers.registry import ProviderRegistry
from app.services.project_service import resolve_active_or_default
from app.settings import Settings

log = logging.getLogger(__name__)

RUN_EVENT = "run"
NODE_RUN_EVENT = "node_run"
RUN_PASSTHROUGH: frozenset[str] = frozenset({RUN_EVENT, NODE_RUN_EVENT})
CANVAS_BUSY = "画布正在运行，等这一批结束或先停止"
CANVAS_CHANGED = "画布刚有改动，请稍后再点一次"
CANVAS_CHANGED_CODE = "canvas_changed"
# 检查期间画布被改了就放锁按新文档重查；连续这么多次都没对上就请用户稍后再点
FREEZE_ATTEMPTS = 3
RUN_NOT_FOUND = "找不到这次运行"
NOT_READY = "还不能生成"
PREVIEW_STALE = "设置有变化，请重新确认调用次数"
PREVIEW_STALE_CODE = "preview_stale"
ACTIVE_RUN_STATUSES: tuple[str, ...] = ("running", "stopping")
# app/models/canvas.py 里「同一画布同时只有一个运行批次」的部分唯一索引（K-4）
ACTIVE_RUN_INDEX = "uq_canvas_runs_active"


class CanvasBusy(Exception):  # noqa: N818
    pass


class CanvasChanged(Exception):  # noqa: N818
    pass


class RunNotFound(LookupError):  # noqa: N818
    pass


class RunProblems(Exception):  # noqa: N818
    def __init__(self, problems: list[Problem]) -> None:
        super().__init__(NOT_READY)
        self.problems = problems


class PreviewStale(Exception):  # noqa: N818
    def __init__(self, result: PreflightAllResult) -> None:
        super().__init__(PREVIEW_STALE)
        self.result = result


def _violates_active_run_index(exc: IntegrityError) -> bool:
    # asyncpg 的原始异常挂在驱动适配层异常的 __cause__ 上，带违反的约束名
    driver_error = getattr(exc.orig, "__cause__", None)
    return getattr(driver_error, "constraint_name", None) == ACTIVE_RUN_INDEX


async def find_active_run(session: AsyncSession, canvas_id: uuid.UUID) -> CanvasRun | None:
    """本画布 running / stopping 的那一个批次（部分唯一索引保证最多一个）。

    运行服务与状态投影共用这一份查询。"""
    run: CanvasRun | None = await session.scalar(
        select(CanvasRun).where(
            CanvasRun.canvas_id == canvas_id, CanvasRun.status.in_(ACTIVE_RUN_STATUSES)
        )
    )
    return run


async def enqueue_advance(arq_pool: ArqRedis, run_id: uuid.UUID) -> None:
    """运行已提交之后才入队推进（worker 读得到行）；入队失败只记日志，兜底扫描每分钟会接上。"""
    try:
        await arq_pool.enqueue_job("advance_canvas_run", str(run_id))
    except Exception as exc:
        log.warning("canvas enqueue advance failed run=%s: %s", run_id, exc)


async def publish_run(bus: EventBus, canvas_id: uuid.UUID, run: CanvasRun) -> None:
    event = Event(type=RUN_EVENT, payload={"run_id": str(run.id), "status": run.status})
    try:
        await bus.publish(canvas_channel(canvas_id), event)
    except Exception as exc:  # 推送失败不影响运行；客户端重连后整份重读运行状态
        log.warning("canvas run publish failed canvas_id=%s run_id=%s: %s", canvas_id, run.id, exc)


async def publish_node_run(bus: EventBus, canvas_id: uuid.UUID, node_run: CanvasNodeRun) -> None:
    error = (
        {"code": node_run.error_code, "message": node_run.error_message}
        if node_run.error_code or node_run.error_message
        else None
    )
    payload = {
        "run_id": str(node_run.run_id),
        "node_id": node_run.node_id,
        "status": node_run.status,
        "attempt": node_run.attempt,
        "generation_id": str(node_run.generation_id) if node_run.generation_id else None,
        "error": error,
    }
    try:
        await bus.publish(canvas_channel(canvas_id), Event(type=NODE_RUN_EVENT, payload=payload))
    except Exception as exc:
        log.warning(
            "canvas node_run publish failed canvas_id=%s node=%s: %s",
            canvas_id,
            node_run.node_id,
            exc,
        )


class RunService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        registry: ProviderRegistry,
        storage: ObjectStorage,
        bus: EventBus,
    ) -> None:
        self._session = session
        self._settings = settings
        self._registry = registry
        self._storage = storage
        self._bus = bus

    async def active_run(self, canvas_id: uuid.UUID) -> CanvasRun | None:
        return await find_active_run(self._session, canvas_id)

    async def create_node_run(
        self, canvas_id: uuid.UUID, owner: User, *, node_id: str, force: bool
    ) -> CanvasRun:
        async def check(canvas: Canvas) -> None:
            result = await preflight_node(
                self._session,
                self._settings,
                self._registry,
                self._storage,
                canvas=canvas,
                owner=owner,
                node_id=node_id,
                force=force,
            )
            if result.problems:
                raise RunProblems(result.problems)

        canvas = await self._check_then_lock(canvas_id, owner, check)
        return await self._start(
            canvas,
            owner,
            trigger="retry" if force else "node",
            target_node_id=node_id,
            plan=[node_id],
        )

    async def create_all_run(
        self, canvas_id: uuid.UUID, owner: User, *, preview_digest: str
    ) -> CanvasRun:
        """运行全部（spec §5.4 / §7.3、计划 C14 第 7 条 / C20）：锁外重算预检与摘要，
        一致才取锁复查、冻结、建运行。"""
        plan: list[str] = []

        async def check(canvas: Canvas) -> None:
            result = await preflight_all(
                self._session,
                self._settings,
                self._registry,
                self._storage,
                canvas=canvas,
                owner=owner,
            )
            if result.problems:
                raise RunProblems(result.problems)
            if result.digest != preview_digest:
                raise PreviewStale(result)
            plan[:] = result.plan

        # 锁内的 canvas.seq 与检查时相同，plan 就是这份文档的计划
        canvas = await self._check_then_lock(canvas_id, owner, check)
        return await self._start(canvas, owner, trigger="all", target_node_id=None, plan=plan)

    async def _check_then_lock(
        self, canvas_id: uuid.UUID, owner: User, check: Callable[[Canvas], Awaitable[None]]
    ) -> Canvas:
        """运行前检查在画布行锁外做，锁内只复查（计划 C20 / 第 2 批终审 #8）：
        读画布 → 锁外检查（读上游正文、生成服务校验）→ 取行锁复查进行中批次与版本；
        版本变了放锁重来，最多 3 次。

        返回锁内、版本与检查时一致的画布（populate_existing 刷新过，seq 相同即内容相同）。"""
        canvases = CanvasService(self._session, self._bus, self._settings)
        for _ in range(FREEZE_ATTEMPTS):
            canvas = await canvases.owned(canvas_id, owner)
            if await self.active_run(canvas.id) is not None:
                await self._session.commit()
                raise CanvasBusy(CANVAS_BUSY)
            checked_seq = canvas.seq
            try:
                await check(canvas)
            except (RunProblems, PreviewStale):
                await self._session.commit()
                raise
            locked = await canvases.owned(canvas_id, owner, lock=True)
            if await self.active_run(locked.id) is not None:
                await self._session.commit()
                raise CanvasBusy(CANVAS_BUSY)
            if locked.seq == checked_seq:
                return locked
            await self._session.commit()  # 检查期间有写入：放锁，按新文档重来
        raise CanvasChanged(CANVAS_CHANGED)

    async def _start(
        self,
        canvas: Canvas,
        owner: User,
        *,
        trigger: str,
        target_node_id: str | None,
        plan: list[str],
    ) -> CanvasRun:
        """在画布行锁内冻结文档、建运行与节点运行、提交（放锁），再推事件。"""
        now = _utcnow()
        nodes = canvas.snapshot["nodes"]
        run = CanvasRun(
            canvas_id=canvas.id,
            owner_user_id=owner.id,
            trigger=trigger,
            target_node_id=target_node_id,
            doc_seq=canvas.seq,
            doc_snapshot=copy.deepcopy(canvas.snapshot),
            project_id=await resolve_active_or_default(self._session, canvas.project_id),
            status="running",
            plan=list(plan),
            created_at=now,
        )
        self._session.add(run)
        try:
            # 部分唯一索引兜底：同一画布同一时间只有一个运行批次（K-4）；冲突在插入（flush）时就报
            await self._session.flush()
            node_runs = [
                CanvasNodeRun(
                    run_id=run.id,
                    canvas_id=canvas.id,
                    node_id=nid,
                    node_name=str(nodes[nid].get("name") or nid),
                    status="pending",
                    created_at=now,
                )
                for nid in plan
            ]
            self._session.add_all(node_runs)
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            # 只有撞上「同时只有一个运行批次」才是画布忙；别的完整性错误原样抛出，不冒充成忙
            if not _violates_active_run_index(exc):
                raise
            raise CanvasBusy(CANVAS_BUSY) from exc
        await publish_run(self._bus, canvas.id, run)
        for node_run in node_runs:
            await publish_node_run(self._bus, canvas.id, node_run)
        return run

    async def stop_run(self, canvas_id: uuid.UUID, owner: User, run_id: uuid.UUID) -> CanvasRun:
        canvas = await CanvasService(self._session, self._bus, self._settings).owned(
            canvas_id, owner
        )
        run = await self._session.scalar(
            select(CanvasRun)
            .where(CanvasRun.id == run_id, CanvasRun.canvas_id == canvas.id)
            .with_for_update()
        )
        if run is None:
            await self._session.commit()
            raise RunNotFound(RUN_NOT_FOUND)
        if run.status == "running":
            run.status = "stopping"
            await self._session.commit()
            await publish_run(self._bus, canvas.id, run)
        else:
            await self._session.commit()
        return run
