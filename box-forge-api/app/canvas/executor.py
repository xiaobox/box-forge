"""画布执行器（spec §7.4 / §7.8、计划 C10）：推进一次运行。运行全部按计划顺序推进：上游失败只停
它的下游；单次推进有提交上限（计划 C15）。

只读运行冻结的 doc_snapshot；同一运行按事务级 advisory lock 串行，拿不到锁就稍后重新入队；
每一步节点 / 运行的状态变化都在画布频道推运行事件。推进可以被任意次重复触发（创建、停止、生成
结束唤醒、兜底扫描）：同一节点运行最多建一条生成（部分唯一索引兜底，撞上就接管已有那条），
生成入队用固定任务 id，重复入队会被去重。"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Awaitable
from datetime import UTC, datetime
from typing import Any, cast

from arq.connections import ArqRedis
from arq.constants import result_key_prefix
from arq.jobs import Job, JobStatus
from redis.exceptions import RedisError
from sqlalchemy import BigInteger, ColumnElement, Row, func, literal, select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.canvas.context import EvalContext, load_context
from app.canvas.evaluate import Evaluator, NodeEvaluation
from app.canvas.executor_helpers import (
    _apply_generation,
    _fail_own,
    _fail_with,
    _generation_request,
    _resolved,
    _reusable,
    _set_error,
    _to,
)
from app.canvas.executor_helpers import lock_key as lock_key
from app.canvas.executor_helpers import run_generation_job_id as run_generation_job_id
from app.canvas.executor_helpers import user_lock_key as user_lock_key
from app.canvas.plan import node_names, plan_dependencies
from app.canvas.preflight import load_upstream_texts
from app.canvas.problems import problem, service_problem
from app.canvas.run_errors import (
    ACCOUNT_UNAVAILABLE_CODE,
    GENERATION_CANCELLED_CODE,
    GENERATION_CANCELLED_MESSAGE,
    SUBMIT_FAILED_CODE,
)
from app.canvas.runs import publish_node_run, publish_run
from app.infra.db import MAX_OVERFLOW, POOL_SIZE
from app.infra.object_storage import ObjectStorage
from app.models import Canvas, CanvasNodeRun, CanvasRun, Generation, User
from app.models.base import _utcnow
from app.observability.events import EventBus
from app.providers.base import GenerationKind
from app.providers.registry import ProviderRegistry
from app.services.generation_service import (
    JOB_ENQUEUE_FAILED_CODE,
    JOB_ENQUEUE_FAILED_MESSAGE,
    GenerationService,
    InFlightLimitExceeded,
)
from app.settings import Settings

log = logging.getLogger(__name__)

LOCK_RETRY_SECONDS = 2
# 每次推进同时占两条连接（advisory lock 的专用连接 + 推进用的会话）；worker 连接池留 7 条给生成 /
# 轮询 / 落库 / 通知等任务。改池子大小时这里跟着变
# （test_concurrent_advances_fit_the_worker_pool 守住）
ADVANCE_CONNECTIONS = 2
RESERVED_FOR_OTHER_JOBS = 7
MAX_CONCURRENT_ADVANCES = (
    POOL_SIZE + MAX_OVERFLOW - RESERVED_FOR_OTHER_JOBS
) // ADVANCE_CONNECTIONS
TERMINAL_RUN_STATUSES: tuple[str, ...] = ("succeeded", "failed", "stopped")
_ACTIVE = ("pending", "waiting", "submitted")
_SUBMITTABLE = ("pending", "waiting")
# 上游处于这些状态时，下游这次不会执行（spec §7.4 失败传递 / 计划 C15）
_BLOCKING = frozenset({"failed", "skipped", "stopped"})
# 一次推进最多提交评估这么多次（每次各载一份评估上下文），到了就让出名额、自我入队接着推（C15）
MAX_SUBMITS_PER_ADVANCE = 40
# 只取同步与接管要用的列，不读可能很大的上游原始响应
_GEN_COLUMNS = (
    Generation.id,
    Generation.status,
    Generation.created_at,
    Generation.output_asset_ids,
    Generation.error_code,
    Generation.error_message,
    Generation.kind,
    Generation.model_id,
    Generation.prompt,
    Generation.params,
    Generation.input_asset_ids,
)


def new_advance_gate() -> asyncio.Semaphore:
    """限制同时推进数量的信号量：worker 进程启动时建一个，该进程所有推进共用。"""
    return asyncio.Semaphore(MAX_CONCURRENT_ADVANCES)


async def advance_run(
    *,
    engine: AsyncEngine,
    session_factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    registry: ProviderRegistry,
    storage: ObjectStorage,
    bus: EventBus,
    arq_pool: ArqRedis,
    gate: asyncio.Semaphore,
    run_id: uuid.UUID,
) -> str:
    """推进一次运行；返回 deferred（锁被占，已延后重新入队）/ skip（运行不存在或已结束）/
    推进后的运行状态。先在 gate 上拿到名额再取连接；锁挂在专用连接的事务上，事务结束（含异常）
    自动释放。到了单次推进上限时，在锁与名额都释放之后再让自己接着推。"""
    async with gate, engine.connect() as lock_conn, lock_conn.begin():
        key = literal(lock_key(run_id), BigInteger)
        if not await lock_conn.scalar(select(func.pg_try_advisory_xact_lock(key))):
            await arq_pool.enqueue_job(
                "advance_canvas_run", str(run_id), _defer_by=LOCK_RETRY_SECONDS
            )
            return "deferred"
        advancer = _Advancer(session_factory, settings, registry, storage, bus, arq_pool)
        result = await advancer.advance(run_id)
    if advancer.yielded:
        # 到了单次推进上限：锁与名额都已释放再让自己接着推（C15 / 审查 S-2）；在锁里入队的话，新任务
        # 可能先被取走、撞上还没释放的锁白等两秒。入队失败由兜底扫描接上
        try:
            await arq_pool.enqueue_job("advance_canvas_run", str(run_id))
        except Exception:
            log.warning("canvas advance re-enqueue failed run=%s", run_id, exc_info=True)
    return result


class _Advancer:
    def __init__(
        self,
        factory: async_sessionmaker[AsyncSession],
        settings: Settings,
        registry: ProviderRegistry,
        storage: ObjectStorage,
        bus: EventBus,
        arq_pool: ArqRedis,
    ) -> None:
        self._factory = factory
        self._settings = settings
        self._registry = registry
        self._storage = storage
        self._bus = bus
        self._arq = arq_pool
        # 本次推进是否因到上限而让出（advance_run 据此在锁外入队）与处理摘要日志的计数
        self.yielded = False
        self._submits = 0
        self._skips = 0
        self._queues = 0

    async def advance(self, run_id: uuid.UUID) -> str:
        started = time.monotonic()
        async with self._factory() as session:
            run = await session.get(CanvasRun, run_id)
            if run is None or run.status in TERMINAL_RUN_STATUSES:
                return "skip"
            canvas_id = run.canvas_id
            await self._sync_submitted(session, run_id, canvas_id)
            run = await self._reload_run(session, run_id)
            if run.status == "stopping":
                for node_run_id in await self._submittable(session, run_id):
                    step = self._stop_node(session, run_id, canvas_id, node_run_id)
                    await self._guarded(session, run_id, canvas_id, node_run_id, step)
            elif run.status == "running":
                self.yielded = await self._progress(session, run)
            result = await self._finish(session, run_id, canvas_id)
        log.info(
            "canvas advance done run=%s submitted=%d skipped=%d queued=%d yielded=%s ms=%d",
            run_id,
            self._submits,
            self._skips,
            self._queues,
            self.yielded,
            int((time.monotonic() - started) * 1000),
        )
        return result

    async def _guarded(
        self,
        session: AsyncSession,
        run_id: uuid.UUID,
        canvas_id: uuid.UUID,
        node_run_id: uuid.UUID,
        step: Awaitable[str],
    ) -> str:
        """处理一个排队中的节点的一步（提交、停止，或按计划推进时的跳过、排队）。数据库以外的意外
        错误（存储签名失败、评估器在某种文档形状上的缺陷等）重试也不会好：记 error 日志，这个节点
        按「提交失败」结束，运行照常收尾、画布能再生成——不然节点一直排队、每次推进都重抛，界面上
        也没有出口。数据库错误照常抛出，交给重试与兜底扫描；Redis 瞬断同样交给重试。"""
        try:
            return await step
        except (SQLAlchemyError, RedisError):
            raise
        except Exception:
            log.exception(
                "canvas advance failed unexpectedly run=%s node_run=%s", run_id, node_run_id
            )
        await session.rollback()
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        _fail_own(node_run, SUBMIT_FAILED_CODE)
        return await self._save(session, canvas_id, node_run, before)

    # ---- 读取（回滚后一律重新取，不在过期对象上读写）----
    async def _reload_run(
        self, session: AsyncSession, run_id: uuid.UUID, *, lock: bool = False
    ) -> CanvasRun:
        run = await session.get(CanvasRun, run_id, populate_existing=True, with_for_update=lock)
        assert run is not None
        return run

    async def _reload_node_run(
        self, session: AsyncSession, node_run_id: uuid.UUID
    ) -> CanvasNodeRun:
        node_run = await session.get(CanvasNodeRun, node_run_id, populate_existing=True)
        assert node_run is not None
        return node_run

    async def _node_runs(self, session: AsyncSession, run_id: uuid.UUID) -> list[CanvasNodeRun]:
        return list(
            await session.scalars(
                select(CanvasNodeRun)
                .where(CanvasNodeRun.run_id == run_id)
                .order_by(CanvasNodeRun.created_at, CanvasNodeRun.id)
                .execution_options(populate_existing=True)
            )
        )

    async def _submittable(self, session: AsyncSession, run_id: uuid.UUID) -> list[uuid.UUID]:
        return [n.id for n in await self._node_runs(session, run_id) if n.status in _SUBMITTABLE]

    async def _generation(
        self, session: AsyncSession, condition: ColumnElement[bool]
    ) -> Row[Any] | None:
        return (await session.execute(select(*_GEN_COLUMNS).where(condition))).first()

    async def _next_attempt(self, session: AsyncSession, canvas_id: uuid.UUID, node_id: str) -> int:
        previous = await session.scalar(
            select(func.max(CanvasNodeRun.attempt)).where(
                CanvasNodeRun.canvas_id == canvas_id, CanvasNodeRun.node_id == node_id
            )
        )
        return int(previous or 0) + 1

    # ---- 写回 ----
    async def _save(
        self, session: AsyncSession, canvas_id: uuid.UUID, node_run: CanvasNodeRun, before: str
    ) -> str:
        """提交；节点状态有变化才推事件（名额仍满时重复推进不刷事件）。"""
        status = node_run.status
        await session.commit()
        if status != before:
            await publish_node_run(self._bus, canvas_id, node_run)
        return status

    # ---- ① 同步已提交节点 ----
    async def _sync_submitted(
        self, session: AsyncSession, run_id: uuid.UUID, canvas_id: uuid.UUID
    ) -> None:
        changed: list[CanvasNodeRun] = []
        for node_run in await self._node_runs(session, run_id):
            if node_run.status != "submitted" or node_run.generation_id is None:
                continue
            _apply_generation(
                node_run, await self._generation(session, Generation.id == node_run.generation_id)
            )
            if node_run.status != "submitted":
                changed.append(node_run)
        if changed:
            await session.commit()
            for node_run in changed:
                await publish_node_run(self._bus, canvas_id, node_run)

    # ---- ② 停止排队中的节点 ----
    async def _stop_node(
        self,
        session: AsyncSession,
        run_id: uuid.UUID,
        canvas_id: uuid.UUID,
        node_run_id: uuid.UUID,
    ) -> str:
        """排队中的节点标停止；节点下已有生成的按 _handover 处理。"""
        existing = await self._generation(session, Generation.canvas_node_run_id == node_run_id)
        if existing is not None:
            return await self._handover(session, run_id, node_run_id, existing)
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        _to(node_run, "stopped")
        return await self._save(session, canvas_id, node_run, before)

    # ---- ③ 按计划推进（C15）----
    async def _progress(self, session: AsyncSession, run: CanvasRun) -> bool:
        """按计划顺序走一遍：上游失败 / 跳过 / 停止 → 跳过；上游还在跑 → 等；上游都有结果 → 提交
        （或沿用）。本轮第一次撞上在途上限后，其余就绪节点直接排队，不评估、不建生成。每个节点的
        一步包在 _guarded 里。节点状态在本轮里只用字符串记：建生成失败会回滚会话，不在过期对象上读
        状态。返回是否因到上限而让出。"""
        run_id, canvas_id = run.id, run.canvas_id
        plan = [str(nid) for nid in run.plan]
        deps = plan_dependencies(run.doc_snapshot, plan)
        names = node_names(run.doc_snapshot)
        records = await self._node_runs(session, run_id)
        rows = {n.node_id: n.id for n in records}
        status = {n.node_id: n.status for n in records}
        limited = False
        for node_id in plan:
            if node_id not in rows or status[node_id] not in _SUBMITTABLE:
                continue
            node_run_id = rows[node_id]
            upstream = [d for d in deps.get(node_id, []) if d in status]
            blocked = next((d for d in upstream if status[d] in _BLOCKING), None)
            if blocked is not None:
                step = self._skip(session, canvas_id, node_run_id, names.get(blocked, blocked))
            elif any(status[d] in _ACTIVE for d in upstream):
                continue  # 上游还没出结果：等它结束的唤醒
            elif limited:
                if status[node_id] == "waiting":
                    continue  # 已在排队：不重读、不空提交
                step = self._queue(session, canvas_id, node_run_id)
            else:
                if self._submits >= MAX_SUBMITS_PER_ADVANCE:
                    return True
                self._submits += 1
                step = self._submit(session, run_id, node_run_id)
            status[node_id] = await self._guarded(session, run_id, canvas_id, node_run_id, step)
            if status[node_id] == "waiting":
                limited = True  # 名额满：本轮不再提交，名额释放的唤醒会接着推进
            elif status[node_id] == "stopped" and await self._stopping(session, run_id):
                # 这一遍中途撞上停止：剩下的交给停止接口入队的那次推进统一标已停止（D17），
                # 不再评估，也不把它们的下游当成「上游没有生成成功」跳过
                return False
        return False

    async def _stopping(self, session: AsyncSession, run_id: uuid.UUID) -> bool:
        return (await self._reload_run(session, run_id)).status == "stopping"

    async def _skip(
        self, session: AsyncSession, canvas_id: uuid.UUID, node_run_id: uuid.UUID, upstream: str
    ) -> str:
        """上游没有生成成功（失败 / 跳过 / 停止）：这次不执行，写明是哪个上游（D12）。"""
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        found = problem(node_run.node_id, "upstream", "upstream_failed", name=upstream)
        _set_error(node_run, found.code, found.message)
        _to(node_run, "skipped")
        self._skips += 1
        return await self._save(session, canvas_id, node_run, before)

    async def _queue(
        self, session: AsyncSession, canvas_id: uuid.UUID, node_run_id: uuid.UUID
    ) -> str:
        """本轮名额已满：直接排队（spec §7.4「本轮不再提交」），名额释放的唤醒会接着推进。"""
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        node_run.status = "waiting"
        self._queues += 1
        return await self._save(session, canvas_id, node_run, before)

    # ---- 提交一个就绪节点（评估、沿用、建生成）----
    async def _submit(
        self, session: AsyncSession, run_id: uuid.UUID, node_run_id: uuid.UUID
    ) -> str:
        run = await self._reload_run(session, run_id)
        node_run = await self._reload_node_run(session, node_run_id)
        canvas_id = run.canvas_id
        existing = await self._generation(session, Generation.canvas_node_run_id == node_run_id)
        if existing is not None:
            # 上次推进建了生成、崩在写回之前：不建第二条，按 _handover 接管或取消
            return await self._handover(session, run_id, node_run_id, existing)
        canvas = await session.get(Canvas, canvas_id, populate_existing=True)
        owner = await session.get(User, run.owner_user_id, populate_existing=True)
        evaluated: tuple[EvalContext, NodeEvaluation] | None = None
        if (
            run.status == "running"  # 已在停止：不白做评估，下面锁住运行行后按已停止结
            and canvas is not None
            and canvas.deleted_at is None
            and owner is not None
            and owner.status == "active"
        ):
            evaluated = await self._evaluate(session, run, owner, node_run.node_id)
        # 写任何结果之前锁运行行、复查停止：与停止接口串行，评估期间落地的停止一律按已停止结；
        # 行锁持有到下一次提交（建生成时持有到 create_generation 提交）
        run = await self._reload_run(session, run_id, lock=True)
        before = node_run.status
        if run.status != "running" or canvas is None or canvas.deleted_at is not None:
            _to(node_run, "stopped")
            return await self._save(session, canvas_id, node_run, before)
        if owner is None or owner.status != "active" or evaluated is None:
            _fail_own(node_run, ACCOUNT_UNAVAILABLE_CODE)
            return await self._save(session, canvas_id, node_run, before)
        ctx, ev = evaluated
        if ev.problems or ev.request is None:
            _fail_with(node_run, ev.problems[0] if ev.problems else None)
            return await self._save(session, canvas_id, node_run, before)
        result = ctx.results.get(node_run.node_id)
        if run.trigger != "retry" and _reusable(result, ev.fingerprint):
            assert result is not None
            node_run.generation_id = result.generation_id
            node_run.reused_from_id = result.node_run_id
            node_run.input_fingerprint = ev.fingerprint
            node_run.resolved_request = _resolved(ev)
            _to(node_run, "reused")  # 不调用、不计费
            return await self._save(session, canvas_id, node_run, before)
        return await self._create(session, run, node_run, owner, ev)

    async def _evaluate(
        self, session: AsyncSession, run: CanvasRun, owner: User, node_id: str
    ) -> tuple[EvalContext, NodeEvaluation]:
        """在运行冻结的文档上评估：先读上游文本正文、给参考 / 编辑视频签给上游用的地址，
        再组装请求。存储读失败不抛，读不到正文的上游按「素材不可用」报。"""
        fresh = await self._fresh_upstream(session, run.id)
        ctx = await load_context(
            session, self._settings, canvas_id=run.canvas_id, owner=owner, snapshot=run.doc_snapshot
        )
        first = Evaluator(ctx, fresh=fresh).evaluate(node_id)
        await load_upstream_texts(ctx, session, self._settings, self._storage, first.text_assets)
        urls: dict[str, str] = {}
        for role in ("ref_video", "edit_video"):
            for asset_id in first.media.get(role, []):
                asset = ctx.assets.get(asset_id)
                if asset is not None:
                    urls[asset_id] = await self._storage.create_presigned_download_url(
                        asset.storage_key, for_upstream=True
                    )
        evaluator = Evaluator(ctx, video_urls=urls, fresh=fresh)
        return ctx, evaluator.evaluate(node_id, with_request=True)

    async def _fresh_upstream(self, session: AsyncSession, run_id: uuid.UUID) -> frozenset[str]:
        """本批里已经成功 / 沿用的节点：就是各自最新的结果，下游评估不对它们做过期判断（C15）。"""
        records = await self._node_runs(session, run_id)
        return frozenset(n.node_id for n in records if n.status in ("succeeded", "reused"))

    async def _create(
        self,
        session: AsyncSession,
        run: CanvasRun,
        node_run: CanvasNodeRun,
        owner: User,
        ev: NodeEvaluation,
    ) -> str:
        """建生成（调用方已锁住运行行并确认仍在运行）→ 入队 → 写回节点。建生成前先取归属人的
        在途名额锁（_lock_owner_quota），同一用户的「数在途 → 建生成行 → 提交」串行。"""
        request = ev.request
        assert request is not None
        # create_generation 会提交 / 回滚会话：先把要用的值取成局部变量，回滚后不再读 ORM 对象
        run_id, canvas_id, project_id = run.id, run.canvas_id, run.project_id
        node_run_id = node_run.id
        owner_id, owner_role = owner.id, owner.role
        primary, secondary = owner.primary_team_id, owner.secondary_team_id
        fingerprint, resolved = ev.fingerprint, _resolved(ev)
        await self._lock_owner_quota(session, owner_id)
        try:
            gen = await GenerationService(
                session, self._settings, self._registry, probe_reference_image=False
            ).create_generation(
                owner_id=owner_id,
                kind=cast(GenerationKind, request.kind),
                model_id=request.model_id,
                prompt=request.prompt,
                params=dict(request.params),
                input_asset_ids=[uuid.UUID(i) for i in request.input_asset_ids],
                project_id=project_id,
                creator_primary_team_id=primary,
                creator_secondary_team_id=secondary,
                actor_role=owner_role,
                canvas_node_run_id=node_run_id,
            )
        except InFlightLimitExceeded:
            # 名额满：排队，名额释放后由唤醒接着提交（与生成页同一个在途上限）
            await session.rollback()
            node_run = await self._reload_node_run(session, node_run_id)
            before = node_run.status
            _to(node_run, "waiting")
            return await self._save(session, canvas_id, node_run, before)
        except IntegrityError as exc:
            await session.rollback()
            existing = await self._generation(session, Generation.canvas_node_run_id == node_run_id)
            if existing is not None:  # 并发撞上部分唯一索引：接管对方已建的那条
                return await self._handover(session, run_id, node_run_id, existing, ev=ev)
            log.warning(
                "canvas create_generation integrity error node_run=%s: %s", node_run_id, exc
            )
            node_run = await self._reload_node_run(session, node_run_id)
            before = node_run.status
            _fail_own(node_run, SUBMIT_FAILED_CODE)
            return await self._save(session, canvas_id, node_run, before)
        except (KeyError, PermissionError, ValueError) as exc:
            await session.rollback()
            node_run = await self._reload_node_run(session, node_run_id)
            before = node_run.status
            _fail_with(node_run, service_problem(node_run.node_id, exc))
            return await self._save(session, canvas_id, node_run, before)
        gen_id = gen.id
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        node_run.attempt = await self._next_attempt(session, canvas_id, node_run.node_id)
        node_run.generation_id = gen_id
        node_run.submitted_at = _utcnow()
        node_run.input_fingerprint = fingerprint
        node_run.resolved_request = resolved
        if await self._enqueue_generation(session, gen_id):
            node_run.status = "submitted"
            _apply_generation(node_run, await self._generation(session, Generation.id == gen_id))
        else:
            _fail_own(node_run, JOB_ENQUEUE_FAILED_CODE)
        return await self._save(session, canvas_id, node_run, before)

    async def _lock_owner_quota(self, session: AsyncSession, owner_id: uuid.UUID) -> None:
        """同一用户的「数在途 → 建生成行 → 提交」串行（计划 C21 / 第 2 批终审 M-2）：多张画布同时被
        名额释放唤醒时，后来的等前一个提交后再数。事务级锁，create_generation 提交 / 回滚即释放；
        锁顺序固定为「运行行锁 → 用户锁」，停止接口只锁运行行，不会互等。生成页不取这把锁。"""
        key = literal(user_lock_key(owner_id), BigInteger)
        await session.execute(select(func.pg_advisory_xact_lock(key)))

    async def _handover(
        self,
        session: AsyncSession,
        run_id: uuid.UUID,
        node_run_id: uuid.UUID,
        gen: Row[Any],
        *,
        ev: NodeEvaluation | None = None,
    ) -> str:
        """节点下已有生成（上次推进建了、崩在写回之前）。运行仍在运行 → 接管；运行已不能继续
        （停止中、画布已删、账号停用）时：生成已不在排队 → 接管；还在排队、已交给 worker 的
        （任务在队里、推迟中或正在跑）照常接管跑完；任务没入过队或已经结束（在调用模型之前就
        出错了）的取消，不再补跑。节点终态只看运行 / 画布 / 账号，与提交时同一口径。"""
        blocker = await self._blocker(session, run_id)
        if blocker is not None and await self._never_started(gen):
            return await self._cancel_unstarted(session, run_id, node_run_id, gen, blocker, ev=ev)
        return await self._adopt_or_cancel(
            session, run_id, node_run_id, gen, ev=ev, blocker=blocker
        )

    async def _cancel_unstarted(
        self,
        session: AsyncSession,
        run_id: uuid.UUID,
        node_run_id: uuid.UUID,
        gen: Row[Any],
        blocker: str,
        *,
        ev: NodeEvaluation | None = None,
    ) -> str:
        """取消没开始的生成，节点按 blocker 结（停止 / 账号不可用）。取消带条件：没更新到说明查
        任务状态之后那份任务已经开始或跑完（生成已不在排队），按生成的实际状态接管，不把节点标成
        停止却丢下这条生成。"""
        cancelled = await session.scalar(
            update(Generation)
            .where(Generation.id == gen.id, Generation.status == "queued")
            .values(
                status="cancelled",
                completed_at=datetime.now(UTC),
                error_code=GENERATION_CANCELLED_CODE,
                error_message=GENERATION_CANCELLED_MESSAGE,
            )
            .returning(Generation.id)
        )
        if cancelled is None:
            current = await self._generation(session, Generation.id == gen.id)
            if current is not None:
                return await self._adopt_or_cancel(
                    session, run_id, node_run_id, current, ev=ev, blocker=blocker
                )
        else:
            log.info(
                "canvas cancelled a queued generation that never started gen=%s reason=%s",
                gen.id,
                blocker,
            )
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        if blocker == "stopped":
            _to(node_run, "stopped")
        else:
            _fail_own(node_run, blocker)
        run = await self._reload_run(session, run_id)
        return await self._save(session, run.canvas_id, node_run, before)

    async def _blocker(self, session: AsyncSession, run_id: uuid.UUID) -> str | None:
        """运行还能不能继续提交：能 → None；运行已不在运行中、画布已删 → 停止；归属人不可用
        → 账号不可用（与 _submit 同一口径）。"""
        run = await self._reload_run(session, run_id)
        if run.status != "running":
            return "stopped"
        canvas = await session.get(Canvas, run.canvas_id, populate_existing=True)
        if canvas is None or canvas.deleted_at is not None:
            return "stopped"
        owner = await session.get(User, run.owner_user_id, populate_existing=True)
        if owner is None or owner.status != "active":
            return ACCOUNT_UNAVAILABLE_CODE
        return None

    async def _never_started(self, gen: Row[Any]) -> bool:
        """生成还在排队，而它的固定 id 任务不在队里、推迟中或正在跑（没交给 worker）。结果键在
        （已结束）而生成仍在排队，说明那份任务在调用模型之前就出错了，与从没入过队同样对待
        （运行已不能继续时取消，不再补跑，#10①）。"""
        if gen.status != "queued":
            return False
        status = await Job(run_generation_job_id(gen.id), self._arq).status()
        return status not in (JobStatus.queued, JobStatus.deferred, JobStatus.in_progress)

    async def _adopt_or_cancel(
        self,
        session: AsyncSession,
        run_id: uuid.UUID,
        node_run_id: uuid.UUID,
        gen: Row[Any],
        *,
        ev: NodeEvaluation | None = None,
        blocker: str | None = None,
    ) -> str:
        """接管本节点运行已有的生成，运行已不能继续时可能改为取消：记下生成行上实际发出的请求；
        指纹按运行冻结的文档算（结果以后才能沿用、不被判成输入已变化；评估出错时指纹记空，照常
        接管）；已经结束的当场同步。运行仍在运行（blocker 为空）时还在排队的补一次入队（固定任务
        id 去重）；运行已不能继续时不补入队，在这里评估过的话评估完再查一次任务，期间已结束就改为
        取消（#10①）。带着评估进来的不再查：调用方刚查过，或生成已不在排队。

        剩下的窗口是最后一次查任务到提交之间的几次数据库往返（毫秒级）：那份任务若恰在这时于调用
        模型之前出错，节点停在已提交、生成停在排队，运行停在「停止中」（画布已删、账号停用时停在
        运行中），由卡死扫描（排队超时取消）与兜底扫描收尾。"""
        evaluate_here = ev is None
        if evaluate_here:
            ev = await self._evaluate_for_fingerprint(session, run_id, node_run_id)
        if blocker is not None and evaluate_here and await self._never_started(gen):
            return await self._cancel_unstarted(session, run_id, node_run_id, gen, blocker, ev=ev)
        run = await self._reload_run(session, run_id)
        node_run = await self._reload_node_run(session, node_run_id)
        before = node_run.status
        if node_run.attempt is None:
            node_run.attempt = await self._next_attempt(session, run.canvas_id, node_run.node_id)
        node_run.generation_id = gen.id
        node_run.submitted_at = node_run.submitted_at or gen.created_at
        node_run.input_fingerprint = ev.fingerprint if ev is not None else None
        node_run.resolved_request = _generation_request(gen)
        node_run.status = "submitted"
        resubmit = blocker is None and gen.status == "queued"
        if resubmit and not await self._enqueue_generation(session, gen.id):
            _fail_own(node_run, JOB_ENQUEUE_FAILED_CODE)
        else:
            # 入队期间 worker 可能已经开始或结束，不能用入队前的 queued 快照覆盖真实结果。
            _apply_generation(node_run, await self._generation(session, Generation.id == gen.id))
        return await self._save(session, run.canvas_id, node_run, before)

    async def _evaluate_for_fingerprint(
        self, session: AsyncSession, run_id: uuid.UUID, node_run_id: uuid.UUID
    ) -> NodeEvaluation | None:
        """接管时在运行冻结的文档上评估，只为算指纹。数据库 / Redis 错误照常抛（交给重试）；
        其他错误记 warning、返回空，照常接管（不能让已入队的生成脱离节点、重复计费，R-1）。
        出错时会话已回滚，调用方之后重新取运行与节点。"""
        run = await self._reload_run(session, run_id)
        owner = await session.get(User, run.owner_user_id, populate_existing=True)
        if owner is None:
            return None
        node_id = (await self._reload_node_run(session, node_run_id)).node_id
        try:
            return (await self._evaluate(session, run, owner, node_id))[1]
        except (SQLAlchemyError, RedisError):
            raise
        except Exception:
            log.warning(
                "canvas adopt evaluation failed run=%s node_run=%s",
                run_id,
                node_run_id,
                exc_info=True,
            )
            await session.rollback()
            return None

    async def _enqueue_generation(self, session: AsyncSession, gen_id: uuid.UUID) -> bool:
        """入队生成；回执异常时先核实真实生成与固定任务 id，避免丢下已开始的付费任务。"""
        job_id = run_generation_job_id(gen_id)
        try:
            job = await self._arq.enqueue_job("run_generation", str(gen_id), _job_id=job_id)
            if job is None:
                await self._requeue_if_finished(gen_id, job_id)
        except Exception as exc:
            log.warning("canvas enqueue run_generation failed gen=%s: %s", gen_id, exc)
            current = await self._generation(session, Generation.id == gen_id)
            if current is not None and current.status != "queued":
                return True
            # enqueue 抛异常不代表 Redis 没收到任务。查询也失败时照常上抛交重试，不能猜失败。
            status = await Job(job_id, self._arq).status()
            if status in (JobStatus.queued, JobStatus.deferred, JobStatus.in_progress):
                return True
            failed = await session.scalar(
                update(Generation)
                .where(Generation.id == gen_id, Generation.status == "queued")
                .values(
                    status="failed",
                    completed_at=datetime.now(UTC),
                    error_code=JOB_ENQUEUE_FAILED_CODE,
                    error_message=JOB_ENQUEUE_FAILED_MESSAGE,
                )
                .returning(Generation.id)
            )
            # 查队列与条件更新之间 worker 仍可能开始；未命中时接管真实状态。
            return failed is None
        return True

    async def _requeue_if_finished(self, gen_id: uuid.UUID, job_id: str) -> None:
        """固定任务 id 被占时 arq 返回 None。上一份任务已结束（结果键保留期内，生成却仍在
        排队：它在开始运行前就出错了）→ 删掉结果键重新入队；还在队里 / 在跑 → 不动。
        占用键也可能在入队被拒后、查询状态前到期：not_found 时只用固定 id 再试一次，不删键；
        如果仅 job 定义键仍在而不在队里，arq 照常拒绝，不猜测它是否可以清掉。
        只在运行仍在运行时走到（运行已不能继续时接管不补入队）。"""
        status = await Job(job_id, self._arq).status()
        if status in (JobStatus.complete, JobStatus.not_found):
            if status is JobStatus.complete:
                await self._arq.delete(result_key_prefix + job_id)
            if await self._arq.enqueue_job("run_generation", str(gen_id), _job_id=job_id):
                log.warning(
                    "canvas run_generation re-enqueued after job=%s gen=%s", status.value, gen_id
                )
                return
        log.info("canvas run_generation not re-enqueued gen=%s job=%s", gen_id, status.value)

    # ---- ④ 收尾 ----
    async def _finish(self, session: AsyncSession, run_id: uuid.UUID, canvas_id: uuid.UUID) -> str:
        run = await self._reload_run(session, run_id)
        statuses = [n.status for n in await self._node_runs(session, run_id)]
        if any(s in _ACTIVE for s in statuses):
            return run.status
        if "stopped" in statuses:
            run.status = "stopped"
        elif "failed" in statuses:
            run.status = "failed"
        else:
            run.status = "succeeded"
        run.finished_at = _utcnow()
        status = run.status
        await session.commit()
        await publish_run(self._bus, canvas_id, run)
        return status
