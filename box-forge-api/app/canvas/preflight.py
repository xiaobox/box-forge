"""运行前检查（spec §7.2、计划 D3 / D4）：画布自己的检查都过了，再把组装好的请求交给生成服务
「只校验不入库」兜底——服务端原有校验一条不漏；名额满不算问题（运行时排队）。"""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from typing import Literal, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.context import EvalContext, load_context, load_texts
from app.canvas.evaluate import Evaluator, NodeEvaluation
from app.canvas.plan import plan_order
from app.canvas.problems import Problem, problem, service_problem
from app.canvas.request_builder import CanvasRequest
from app.canvas.results import NodeResult, latest_node_runs
from app.canvas.rules import GENERATE_TYPES
from app.infra.object_storage import ObjectStorage
from app.models import Canvas, User
from app.providers.base import GenerationKind
from app.providers.registry import ProviderRegistry
from app.schemas.canvas_runs import RunCategory
from app.services.generation_service import GenerationService
from app.settings import Settings

log = logging.getLogger(__name__)

CATEGORY_OF_KIND: dict[str, RunCategory] = {
    "text_generation": "text",
    "text_to_image": "image",
    "text_to_video": "video",
    "image_to_video": "video",
    "text_to_speech": "audio",
}


def empty_counts() -> dict[str, int]:
    return {"text": 0, "image": 0, "video": 0, "audio": 0}


@dataclass(frozen=True)
class PreflightResult:
    problems: list[Problem]
    counts: dict[str, int] = field(default_factory=empty_counts)
    reuse: int = 0
    evaluation: NodeEvaluation | None = None


async def load_upstream_texts(
    ctx: EvalContext,
    session: AsyncSession,
    settings: Settings,
    storage: ObjectStorage,
    asset_ids: Iterable[str],
) -> None:
    """读上游文本作品正文（只传评估给出的可用素材 / 可用结果的产出），对象存储读取有上限地并发
    （load_texts）。对象存储读失败只记日志、不中断：读不到正文的上游在组装请求时按「素材不可用」
    报给用户，检查接口不因存储故障出错。数据库错误照常抛出——吞掉它只会让下一条查询在已中止的
    事务上报一个更难追的错。"""
    failures = await load_texts(ctx, session, settings, storage, asset_ids)
    for asset_id, exc in failures.items():
        log.warning("canvas upstream text read failed asset_id=%s: %s", asset_id, exc)


async def check_with_generation_service(
    session: AsyncSession,
    settings: Settings,
    registry: ProviderRegistry,
    *,
    request: CanvasRequest,
    owner: User,
    project_id: uuid.UUID | None,
    node_id: str,
) -> Problem | None:
    """组装好的请求交给生成服务「只校验不入库」（D3）。放在保存点里：prepare_generation 可能懒建
    默认项目（只 flush）；回滚保存点只撤销这一段，不让本会话里已加载的画布 / 用户对象整体过期
    （调用方之后还要用）。名额满不算问题。调用方不得持有画布行锁（C20）。"""
    savepoint = await session.begin_nested()
    try:
        await GenerationService(
            session, settings, registry, probe_reference_image=False
        ).prepare_generation(
            owner_id=owner.id,
            kind=cast(GenerationKind, request.kind),
            model_id=request.model_id,
            prompt=request.prompt,
            params=dict(request.params),
            input_asset_ids=[uuid.UUID(i) for i in request.input_asset_ids],
            project_id=project_id,
            creator_secondary_team_id=owner.secondary_team_id,
            actor_role=owner.role,
            enforce_in_flight=False,
        )
    except (KeyError, PermissionError, ValueError) as exc:
        return service_problem(node_id, exc)
    finally:
        await savepoint.rollback()
    return None


async def preflight_node(
    session: AsyncSession,
    settings: Settings,
    registry: ProviderRegistry,
    storage: ObjectStorage,
    *,
    canvas: Canvas,
    owner: User,
    node_id: str,
    force: bool,
) -> PreflightResult:
    nodes = canvas.snapshot.get("nodes") if isinstance(canvas.snapshot, dict) else None
    node = nodes.get(node_id) if isinstance(nodes, dict) else None
    if not isinstance(node, dict) or node.get("type") not in GENERATE_TYPES:
        missing = problem(node_id, "node", "node_missing")
        return PreflightResult(problems=[replace(missing, subject=node_id)])
    ctx = await load_context(
        session, settings, canvas_id=canvas.id, owner=owner, snapshot=canvas.snapshot
    )
    first = Evaluator(ctx).evaluate(node_id)
    await load_upstream_texts(ctx, session, settings, storage, first.text_assets)
    ev = Evaluator(ctx).evaluate(node_id, with_request=True)
    problems = list(ev.problems)
    if not problems and ev.request is not None:
        found = await check_with_generation_service(
            session,
            settings,
            registry,
            request=ev.request,
            owner=owner,
            project_id=canvas.project_id,
            node_id=node_id,
        )
        if found is not None:
            problems.append(found)
    problems = [replace(p, subject=node_id) for p in problems]
    result = ctx.results.get(node_id)
    reuse = (
        not force
        and not problems
        and ev.fingerprint is not None
        and result is not None
        and result.usable
        and result.fingerprint == ev.fingerprint
    )
    counts = empty_counts()
    if not problems and not reuse and ev.request is not None:
        counts[CATEGORY_OF_KIND[ev.request.kind]] = 1
    return PreflightResult(problems=problems, counts=counts, reuse=1 if reuse else 0, evaluation=ev)


# 运行全部里一个节点要调用模型的原因（确认弹窗的明细，2026-10-05）。只给按现有信息分得清的：
# 从没生成过 / 上次没有生成成功（失败、停止、被跳过）/ 上次的结果已删除 /
# 上游这次要重新生成 / 输入变了
RunAllReason = Literal["never", "last_unfinished", "result_unavailable", "upstream", "changed"]
UNFINISHED_RUN_STATUSES: frozenset[str] = frozenset({"failed", "stopped", "skipped"})


@dataclass(frozen=True)
class RunAllDecision:
    """运行全部里一个生成节点的调用决定：调用模型还是沿用上次结果、属于哪一类、用哪个具体模型。
    name / reason 只给确认弹窗的明细看，不进摘要（D15）。"""

    node_id: str
    action: Literal["call", "reuse"]
    category: RunCategory | None
    model_id: str | None
    name: str = ""
    reason: RunAllReason | None = None


@dataclass(frozen=True)
class PreflightAllResult:
    problems: list[Problem]
    plan: list[str]
    decisions: list[RunAllDecision]
    counts: dict[str, int] = field(default_factory=empty_counts)
    reuse: int = 0
    digest: str | None = None


def preview_digest(decisions: Iterable[RunAllDecision]) -> str:
    """调用次数确认的摘要（C14 第 6 条 / D15）：只看每个节点调用还是沿用、类别、具体模型，
    按节点 id 排序（挪位置改变计划顺序但不改变摘要）。"""
    nodes = sorted([d.node_id, d.action, d.category, d.model_id] for d in decisions)
    raw = json.dumps(
        {"v": 1, "scope": "all", "nodes": nodes},
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _call_reason(
    ev: NodeEvaluation, result: NodeResult | None, last_run_status: str | None
) -> RunAllReason:
    """要调用的节点为什么调用：没有成功结果时看最近一次运行；有结果但不可用是作品被删；结果还在时，
    上游本批要重新生成排在「输入变了」之前（上游没出新结果，指纹本就算不出来）。"""
    if result is None:
        return "last_unfinished" if last_run_status in UNFINISHED_RUN_STATUSES else "never"
    if not result.usable:
        return "result_unavailable"
    if ev.pending_upstream:
        return "upstream"
    return "changed"


def _category(ev: NodeEvaluation) -> RunCategory | None:
    kind = (ev.model.info or {}).get("kind")
    return CATEGORY_OF_KIND.get(kind) if isinstance(kind, str) else None


def _dedupe(problems: Iterable[Problem]) -> list[Problem]:
    """同一 (node_id, field, code, message) 只留第一条：同一个上游问题被多个下游报出时
    只列一次。"""
    seen: set[tuple[str, str, str, str]] = set()
    out: list[Problem] = []
    for p in problems:
        key = (p.node_id, p.field, p.code, p.message)
        if key not in seen:
            seen.add(key)
            out.append(p)
    return out


async def preflight_all(
    session: AsyncSession,
    settings: Settings,
    registry: ProviderRegistry,
    storage: ObjectStorage,
    *,
    canvas: Canvas,
    owner: User,
) -> PreflightAllResult:
    """运行全部的运行前检查与调用次数预估（spec §7.2 / §7.3、计划 C14）。不产生任何生成；调用方不得
    持有画布行锁（C20：这里会读上游正文、调生成服务校验）。"""
    plan = plan_order(canvas.snapshot)
    if not plan:
        return PreflightAllResult(
            problems=[problem("", "canvas", "nothing_to_run")], plan=[], decisions=[]
        )
    ctx = await load_context(
        session, settings, canvas_id=canvas.id, owner=owner, snapshot=canvas.snapshot
    )
    last_runs = await latest_node_runs(session, canvas.id, plan)
    nodes = canvas.snapshot.get("nodes") if isinstance(canvas.snapshot, dict) else None
    evaluator = Evaluator(ctx)
    problems: list[Problem] = []
    decisions: list[RunAllDecision] = []
    ready: list[tuple[str, bool]] = []  # (节点, 是否沿用)：第二轮带请求评估的节点
    for node_id in plan:
        ev = evaluator.evaluate(node_id)
        result = ctx.results.get(node_id)
        reuse = (
            not ev.problems
            and not ev.pending_upstream
            and ev.fingerprint is not None
            and result is not None
            and result.usable
            and result.fingerprint == ev.fingerprint
        )
        if reuse:
            ready.append((node_id, True))
        else:
            evaluator.mark_planned(node_id)
            if not ev.problems and not ev.pending_upstream:
                ready.append((node_id, False))
        node = nodes.get(node_id) if isinstance(nodes, dict) else None
        last_run = last_runs.get(node_id)
        decisions.append(
            RunAllDecision(
                node_id,
                "reuse" if reuse else "call",
                _category(ev),
                ev.model.model_id,
                name=str(node.get("name") or "") if isinstance(node, dict) else "",
                reason=None
                if reuse
                else _call_reason(ev, result, last_run.status if last_run else None),
            )
        )
        problems.extend(replace(p, subject=node_id) for p in ev.problems)
    # 输入现在就齐全的节点：读上游正文、组装请求。上游正文在第二轮之前合并去重、一次并发读完
    # （一个节点通常只有一两段上游文本，逐节点读几乎没有并发）。沿用的也组装一次（终审 M1）：
    # 执行器沿用前同样要求请求组装成功，这里不查就会出现「预估沿用、执行失败」；沿用不提交，
    # 不交生成服务校验。要调用的再交生成服务只校验。等本批上游的节点，依赖上游产出的检查在
    # 执行器提交那一刻做（spec §7.2）
    await load_upstream_texts(
        ctx,
        session,
        settings,
        storage,
        [a for node_id, _ in ready for a in evaluator.evaluate(node_id).text_assets],
    )
    for node_id, reuse in ready:
        ev = evaluator.evaluate(node_id, with_request=True)
        problems.extend(replace(p, subject=node_id) for p in ev.problems)
        if not reuse and not ev.problems and ev.request is not None:
            found = await check_with_generation_service(
                session,
                settings,
                registry,
                request=ev.request,
                owner=owner,
                project_id=canvas.project_id,
                node_id=node_id,
            )
            if found is not None:
                problems.append(replace(found, subject=node_id))
    # 第二轮的问题接在第一轮之后收集；整张列表按检查出它的节点在计划里的位置稳定排序（C14 #4），
    # 再去重：「去修改」定位的第一处、去重留下的那条，都是计划里最靠前的
    position = {nid: i for i, nid in enumerate(plan)}
    problems.sort(key=lambda p: position.get(p.subject or "", len(plan)))
    problems = _dedupe(problems)
    counts = empty_counts()
    for d in decisions:
        if d.action == "call" and d.category is not None:
            counts[d.category] += 1
    return PreflightAllResult(
        problems=problems,
        plan=plan,
        decisions=decisions,
        counts=counts,
        reuse=sum(1 for d in decisions if d.action == "reuse"),
        digest=None if problems else preview_digest(decisions),
    )
