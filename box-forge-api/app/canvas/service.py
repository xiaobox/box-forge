"""画布服务（spec §4 / §5）：列表、新建、查看（含管理员只读）、改名 / 置顶 / 改项目、删除；
写入落库与推送（Task 9）、复制（Task 11）。"""

from __future__ import annotations

import base64
import binascii
import copy
import hashlib
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import partial
from typing import Any

import anyio.to_thread
from sqlalchemy import (
    any_,
    case,
    func,
    literal_column,
    select,
    type_coerce,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.doc import (
    DOC_SCHEMA_VERSION,
    THUMB_EDGE_FIELDS,
    THUMB_NODE_FIELDS,
    empty_snapshot,
)
from app.canvas.eligibility import can_view_readonly
from app.canvas.ops import apply_ops
from app.canvas.results import COPY_GENERATION_STATUSES, latest_result_records
from app.canvas.rules import (
    MODULE_RULES,
    AssetFact,
    TooManyAssetRefs,
    WriteContext,
    asset_ids_in_ops,
    contains_nul,
)
from app.canvas.sql_arrays import uuid_array
from app.models import (
    Asset,
    AuditLog,
    Canvas,
    CanvasNodeRun,
    CanvasOp,
    CanvasRun,
    Project,
    User,
)
from app.models.base import _utcnow
from app.observability.events import Event, EventBus
from app.services.audit_service import write_audit
from app.services.project_service import ensure_default_project, resolve_active_or_default
from app.settings import Settings

log = logging.getLogger(__name__)

DEFAULT_TITLE = "未命名画布"
TITLE_MAX = 60
COPY_SUFFIX = " 副本"
TITLE_INVALID = "画布名称需要 1–60 个字"
PROJECT_INVALID = "这个项目不存在或已停用，换一个项目"
ASSET_REFS_TOO_MANY = "单次修改涉及的素材太多"
_MAX_OFFSET = 2**63 - 1  # PostgreSQL OFFSET 取 bigint
# 画布删除后在推送频道上发的控制事件：不带 seq、不补放，事件流收到后发一帧无 id 的控制帧并结束
CANVAS_DELETED_EVENT = "deleted"
# 事件流一次补放的上限：积压的写入超过任一项就不逐条补放，改发 reload 让客户端整份重新读取画布
CANVAS_REPLAY_MAX_ROWS = 200
CANVAS_REPLAY_MAX_OPS = 5000
# 只读查看审计的去重窗口（spec §10.3 / 用户 2026-10-04 答复 2）
READONLY_VIEW_AUDIT_WINDOW = timedelta(minutes=30)


class CanvasNotFound(LookupError):  # noqa: N818
    """不存在、已删除、或无权查看：一律同一个错误（防探测）。"""


class CanvasInvalid(ValueError):  # noqa: N818
    """名称 / 项目不合法（路由映射 422，消息直接给用户看）。"""


class CanvasPilotRequired(PermissionError):  # noqa: N818
    """归属人本人查看画布、但没过试点准入（第 4 批 spec §10.4：归属人仍须过试点准入）。路由 403。"""


def canvas_channel(canvas_id: uuid.UUID) -> str:
    return f"canvas:{canvas_id}"


def clean_title(raw: str) -> str:
    title = raw.strip()
    if not 1 <= len(title) <= TITLE_MAX or contains_nul(title):
        raise CanvasInvalid(TITLE_INVALID)
    return title


def copy_title(title: str) -> str:
    return title[: TITLE_MAX - len(COPY_SUFFIX)] + COPY_SUFFIX


def _without_delete_value(op: dict[str, Any]) -> dict[str, Any]:
    """del 不看 value：去掉它，免得请求里的任意内容（含 PostgreSQL 存不了的 NUL）
    随落地的 op 进写入日志与推送。"""
    if op.get("op") == "del" and "value" in op:
        return {key: item for key, item in op.items() if key != "value"}
    return op


def encode_offset_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(f"o:{offset}".encode()).decode()


def decode_offset_cursor(cursor: str) -> int:
    try:
        text = base64.urlsafe_b64decode(cursor.encode()).decode()
    except (binascii.Error, UnicodeDecodeError, ValueError) as exc:
        raise ValueError("bad cursor") from exc
    if not text.startswith("o:") or not text[2:].isdigit():
        raise ValueError("bad cursor")
    offset = int(text[2:])
    # 超出数据库整数范围的伪造偏移量按无效游标处理，不让它落到查询里变成 500
    if offset > _MAX_OFFSET:
        raise ValueError("bad cursor")
    return offset


def escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def readonly_view_lock_key(viewer_id: uuid.UUID, canvas_id: uuid.UUID) -> int:
    """「查看者 × 画布」的事务级锁键（pg_advisory_xact_lock 收 bigint）。"""
    digest = hashlib.sha256(f"canvas-view:{viewer_id}:{canvas_id}".encode()).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


_EMPTY_JSONB = literal_column("'{}'::jsonb", type_=JSONB)


def _object_or_empty(expr: Any) -> Any:
    return case((func.jsonb_typeof(expr) == "object", expr), else_=_EMPTY_JSONB)


def _jsonb_get(expr: Any, key: str) -> Any:
    # 用 -> 而不是下标：值不是对象（字符串、数组）时 -> 返回 NULL，不报错
    return type_coerce(expr, JSONB).op("->", return_type=JSONB)(key)


def _picked_members(snapshot: Any, entity: Any, key: str, fields: tuple[str, ...]) -> Any:
    """snapshot->key 这张表里每一项只留 fields 几个字段，拼回同形状的对象。"""
    each = (
        func.jsonb_each(_object_or_empty(_jsonb_get(snapshot, key)))
        .table_valued("key", "value")
        .alias(f"thumb_{key}")
    )
    picked = func.jsonb_build_object(
        *[part for field in fields for part in (field, _jsonb_get(each.c.value, field))]
    )
    members = (
        select(func.jsonb_object_agg(each.c.key, picked))
        .select_from(each)
        .correlate(entity)
        .scalar_subquery()
    )
    return func.coalesce(members, _EMPTY_JSONB)


def thumbnail_source(snapshot: Any = Canvas.snapshot, entity: Any = Canvas) -> Any:
    """流程缩略图的数据源：在数据库里只投影节点的类型 / 坐标 / 尺寸与连线端点，正文、提示词等大字段
    不出库；形状与快照一致，直接交给 thumbnail_of。画布列表用默认值，模版库传
    CanvasTemplate.snapshot / CanvasTemplate（第 4 批 spec §8.2 / §14）。"""
    return type_coerce(
        func.jsonb_build_object(
            "nodes",
            _picked_members(snapshot, entity, "nodes", THUMB_NODE_FIELDS),
            "edges",
            _picked_members(snapshot, entity, "edges", THUMB_EDGE_FIELDS),
        ),
        JSONB,
    )


@dataclass(frozen=True)
class CanvasView:
    canvas: Canvas
    owner: User
    readonly: bool


@dataclass(frozen=True)
class CanvasListRow:
    id: uuid.UUID
    title: str
    pinned_at: datetime | None
    created_at: datetime
    updated_at: datetime
    project_id: uuid.UUID | None
    project_name: str | None
    project_color: str | None
    project_icon_storage_key: str | None
    # 只有 list_canvases(include_thumbnail_source=True) 会填：SQL 投影出的瘦快照
    # （节点只有类型 / 坐标 / 尺寸，连线只有端点），只能交给 thumbnail_of，不是完整文档
    thumbnail_source: dict[str, Any] | None = None


@dataclass(frozen=True)
class CanvasApplyOutcome:
    seq: int
    applied: list[dict[str, Any]]
    rejected: list[dict[str, Any]]
    duplicate: bool


class CanvasService:
    def __init__(self, session: AsyncSession, event_bus: EventBus, settings: Settings) -> None:
        self._session = session
        self._bus = event_bus
        self._settings = settings

    async def list_canvases(
        self,
        owner: User,
        *,
        q: str | None,
        offset: int,
        limit: int,
        include_thumbnail_source: bool,
    ) -> tuple[list[CanvasListRow], int | None]:
        columns: list[Any] = [
            Canvas.id,
            Canvas.title,
            Canvas.pinned_at,
            Canvas.created_at,
            Canvas.updated_at,
            Canvas.project_id,
            Project.name.label("project_name"),
            Project.color.label("project_color"),
            Project.icon_storage_key.label("project_icon_storage_key"),
        ]
        if include_thumbnail_source:
            columns.append(thumbnail_source().label("thumbnail_source"))
        stmt = (
            select(*columns)
            .outerjoin(Project, Project.id == Canvas.project_id)
            .where(Canvas.owner_user_id == owner.id, Canvas.deleted_at.is_(None))
        )
        needle = (q or "").strip()
        # 名称最长 60 字、不含 NUL：超长或带 NUL 的搜索词不可能命中，直接返回空
        if len(needle) > TITLE_MAX or contains_nul(needle):
            return [], None
        if needle:
            stmt = stmt.where(Canvas.title.ilike(f"%{escape_like(needle)}%", escape="\\"))
        stmt = (
            stmt.order_by(
                Canvas.pinned_at.desc().nulls_last(), Canvas.updated_at.desc(), Canvas.id.desc()
            )
            .offset(offset)
            .limit(limit + 1)
        )
        rows = (await self._session.execute(stmt)).all()
        next_offset = offset + limit if len(rows) > limit else None
        return [
            CanvasListRow(
                id=r.id,
                title=r.title,
                pinned_at=r.pinned_at,
                created_at=r.created_at,
                updated_at=r.updated_at,
                project_id=r.project_id,
                project_name=r.project_name,
                project_color=r.project_color,
                project_icon_storage_key=r.project_icon_storage_key,
                thumbnail_source=r.thumbnail_source if include_thumbnail_source else None,
            )
            for r in rows[:limit]
        ], next_offset

    async def row_of(self, canvas: Canvas) -> CanvasListRow:
        """单张画布的列表行（元信息 + 项目归属），不带缩略图来源；完整文档读 canvas.snapshot。"""
        project = (
            (
                await self._session.execute(
                    select(Project.name, Project.color, Project.icon_storage_key).where(
                        Project.id == canvas.project_id
                    )
                )
            ).one_or_none()
            if canvas.project_id is not None
            else None
        )
        return CanvasListRow(
            id=canvas.id,
            title=canvas.title,
            pinned_at=canvas.pinned_at,
            created_at=canvas.created_at,
            updated_at=canvas.updated_at,
            project_id=canvas.project_id,
            project_name=project.name if project else None,
            project_color=project.color if project else None,
            project_icon_storage_key=project.icon_storage_key if project else None,
        )

    async def active_project_id(self, project_id: uuid.UUID | None) -> uuid.UUID:
        if project_id is None:
            return await ensure_default_project(self._session)
        status = await self._session.scalar(select(Project.status).where(Project.id == project_id))
        if status != "active":
            raise CanvasInvalid(PROJECT_INVALID)
        return project_id

    async def create_canvas(
        self, owner: User, *, title: str | None, project_id: uuid.UUID | None
    ) -> Canvas:
        clean = DEFAULT_TITLE if title is None or not title.strip() else clean_title(title)
        resolved = await self.active_project_id(project_id)
        now = _utcnow()
        canvas = Canvas(
            owner_user_id=owner.id,
            title=clean,
            project_id=resolved,
            snapshot=empty_snapshot(),
            seq=0,
            schema_version=DOC_SCHEMA_VERSION,
            created_at=now,
            updated_at=now,
        )
        self._session.add(canvas)
        await self._session.commit()
        return canvas

    async def _audit_readonly_view(self, viewer: User, canvas: Canvas, owner: User) -> None:
        """只读查看审计：同一查看者对同一画布 30 分钟内只记一条。先取「查看者 × 画布」的事务级锁，
        再查最近 30 分钟有没有记过，没有才写；提交即释放锁（同一时刻两个页签打开也只记一条）。

        去重依赖「读已提交」：等到锁之后的那条查询必须看得到对方刚提交的那一行。
        可重复读事务的快照在第一条语句时就定了（view_canvas 拿锁前已查过一次），
        并发两次会各写一条，所以不要在可重复读事务里调用 audit=True。"""
        await self._session.execute(
            select(func.pg_advisory_xact_lock(readonly_view_lock_key(viewer.id, canvas.id)))
        )
        recent = await self._session.scalar(
            select(AuditLog.id)
            .where(
                AuditLog.actor_user_id == viewer.id,
                AuditLog.action == "canvas.view_readonly",
                AuditLog.target_type == "canvas",
                AuditLog.target_id == str(canvas.id),
                AuditLog.created_at > _utcnow() - READONLY_VIEW_AUDIT_WINDOW,
            )
            .limit(1)
        )
        if recent is None:
            await write_audit(
                self._session,
                actor_user_id=viewer.id,
                action="canvas.view_readonly",
                target_type="canvas",
                target_id=str(canvas.id),
                after={"owner_user_id": str(owner.id)},
            )
        await self._session.commit()

    async def view_canvas(
        self, canvas_id: uuid.UUID, viewer: User, *, audit: bool, viewer_pilot: bool
    ) -> CanvasView:
        """归属人（须过试点准入）或能只读查看的管理员（不看试点，spec §10.4）；
        其余一律 CanvasNotFound。"""
        row = (
            await self._session.execute(
                select(Canvas, User)
                .join(User, User.id == Canvas.owner_user_id)
                .where(Canvas.id == canvas_id, Canvas.deleted_at.is_(None))
                .execution_options(populate_existing=True)
            )
        ).one_or_none()
        if row is None:
            raise CanvasNotFound(str(canvas_id))
        canvas, owner = row
        if owner.id == viewer.id:
            if not viewer_pilot:
                raise CanvasPilotRequired(str(canvas_id))
            return CanvasView(canvas=canvas, owner=owner, readonly=False)
        if not can_view_readonly(viewer, owner):
            raise CanvasNotFound(str(canvas_id))
        if audit:
            await self._audit_readonly_view(viewer, canvas, owner)
        return CanvasView(canvas=canvas, owner=owner, readonly=True)

    async def owned(self, canvas_id: uuid.UUID, actor: User, *, lock: bool = False) -> Canvas:
        """归属人本人、未删除的画布；别人的、已删的、不存在的一律 CanvasNotFound（路由转 404）。"""
        stmt = (
            select(Canvas)
            .where(
                Canvas.id == canvas_id,
                Canvas.deleted_at.is_(None),
                Canvas.owner_user_id == actor.id,
            )
            .execution_options(populate_existing=True)
        )
        if lock:
            stmt = stmt.with_for_update()
        canvas = await self._session.scalar(stmt)
        if canvas is None:
            raise CanvasNotFound(str(canvas_id))
        return canvas

    async def update_meta(
        self, canvas_id: uuid.UUID, actor: User, changes: dict[str, Any]
    ) -> Canvas:
        canvas = await self.owned(canvas_id, actor)
        now = _utcnow()
        if "title" in changes:
            canvas.title = clean_title(changes["title"])
            canvas.updated_at = now
        if "project_id" in changes:
            canvas.project_id = await self.active_project_id(changes["project_id"])
            canvas.updated_at = now
        if "pinned" in changes:
            canvas.pinned_at = now if changes["pinned"] else None
        await self._session.commit()
        return canvas

    async def delete_canvas(self, canvas_id: uuid.UUID, actor: User) -> list[uuid.UUID]:
        """软删除画布，运行中的批次改成停止中；返回这次被改成停止中的运行 id
        （已提交，调用方逐个入队推进）。"""
        canvas = await self.owned(canvas_id, actor)
        canvas.deleted_at = _utcnow()
        stopped = list(
            await self._session.scalars(
                update(CanvasRun)
                .where(CanvasRun.canvas_id == canvas.id, CanvasRun.status == "running")
                .values(status="stopping")
                .returning(CanvasRun.id)
            )
        )
        await self._session.commit()
        try:
            await self._bus.publish(
                canvas_channel(canvas_id), Event(type=CANVAS_DELETED_EVENT, payload={})
            )
        except Exception as exc:
            # 已经删除；没收到的客户端下次读写画布时拿到 404
            log.warning("canvas deleted publish failed canvas_id=%s: %s", canvas_id, exc)
        return stopped

    async def _asset_facts(self, ids: set[str], owner_id: uuid.UUID) -> dict[str, AssetFact]:
        """本次写入里出现的素材的归属与类型。已删除的素材照样查出类型、只是不算本人的：
        新引用 / 换上时规则按 asset_not_owned 拒收；节点里原有的素材免归属检查，
        但被这次写入挪动时仍要核对类型（查不到事实规则会放行，所以不能滤掉整行）。"""
        if not ids:
            return {}
        rows = (
            await self._session.execute(
                select(Asset.id, Asset.kind, Asset.owner_user_id, Asset.deleted_at).where(
                    Asset.id == any_(uuid_array(uuid.UUID(i) for i in ids))
                )
            )
        ).all()
        return {
            str(r.id): AssetFact(
                kind=r.kind, owned=r.owner_user_id == owner_id and r.deleted_at is None
            )
            for r in rows
        }

    async def apply(
        self,
        canvas_id: uuid.UUID,
        *,
        ops: list[dict[str, Any]],
        client_op_id: str,
        actor: User,
    ) -> CanvasApplyOutcome:
        """只有归属人能写；被拒的 op 逐条带原因返回，200 不代表全部落地。

        幂等只认 client_op_id：同一 id 再来一次（哪怕内容不同）都返回第一次的结果、
        duplicate=True，不再应用（与 growth 一致；前端每次写入都生成新 id）。"""
        ops = [_without_delete_value(op) for op in ops]
        # 素材数超限整次不生效：在加行锁之前判断，不查库、不占锁
        try:
            asset_ids = asset_ids_in_ops(ops)
        except TooManyAssetRefs as exc:
            raise CanvasInvalid(ASSET_REFS_TOO_MANY) from exc
        # populate_existing 会覆盖未 flush 的改动（生产会话 autoflush=False），先 flush 调用方的改动
        await self._session.flush()
        canvas = await self.owned(canvas_id, actor, lock=True)
        existing = await self._session.scalar(
            select(CanvasOp).where(
                CanvasOp.canvas_id == canvas.id, CanvasOp.client_op_id == client_op_id
            )
        )
        # 没有写入的分支只需释放行锁：用 commit 不用 rollback（rollback 让已加载对象过期）
        if existing is not None:
            duplicate = CanvasApplyOutcome(
                seq=existing.seq,
                applied=list(existing.ops),
                rejected=list(existing.result.get("rejected", [])),
                duplicate=True,
            )
            await self._session.commit()
            return duplicate
        context = WriteContext(
            assets=await self._asset_facts(asset_ids, canvas.owner_user_id),
            max_nodes=self._settings.canvas_max_nodes,
        )
        # 纯计算放到工作线程：每个 API 副本只有一个进程，大批写入（近万条连线约 4 秒）
        # 在事件循环上算会卡住整个副本。线程里不碰会话与 ORM，快照先在这边取出
        snapshot = canvas.snapshot
        result = await anyio.to_thread.run_sync(
            partial(apply_ops, snapshot, ops, origin="user", rules=MODULE_RULES, context=context)
        )
        # 写入日志只存落地的 op 与 {index, reason}：被拒 op 的原值可能落不了库（如含 NUL）
        rejected = [{"index": r.index, "reason": r.reason} for r in result.rejected]
        if not result.applied:
            unchanged = canvas.seq
            await self._session.commit()
            return CanvasApplyOutcome(seq=unchanged, applied=[], rejected=rejected, duplicate=False)
        canvas.seq += 1
        canvas.snapshot = result.snapshot
        canvas.updated_at = _utcnow()
        seq = canvas.seq
        self._session.add(
            CanvasOp(
                canvas_id=canvas.id,
                seq=seq,
                origin="user",
                client_op_id=client_op_id,
                ops=result.applied,
                result={"rejected": rejected},
            )
        )
        await self._session.commit()
        try:
            await self._bus.publish(
                canvas_channel(canvas.id),
                Event(
                    type="ops",
                    payload={
                        "seq": seq,
                        "origin": "user",
                        "client_op_id": client_op_id,
                        "ops": result.applied,
                    },
                ),
            )
        except Exception as exc:
            # 已经落库；漏掉的这条由客户端带 Last-Event-ID 重连时补放
            log.warning("canvas ops publish failed canvas_id=%s seq=%s: %s", canvas.id, seq, exc)
        return CanvasApplyOutcome(
            seq=seq, applied=result.applied, rejected=rejected, duplicate=False
        )

    async def live_seq(self, canvas_id: uuid.UUID) -> int | None:
        """画布仍存在且未删除时的当前 seq，否则 None（不看权限）。事件流订阅后据此补上
        「检查通过—订阅完成」之间的删除，并核对续传起点有没有超过画布现有的序号。"""
        row = (
            await self._session.execute(
                select(Canvas.seq, Canvas.deleted_at).where(Canvas.id == canvas_id)
            )
        ).one_or_none()
        if row is None or row.deleted_at is not None:
            return None
        return int(row.seq)

    async def ops_backlog_sizes(
        self, canvas_id: uuid.UUID, after_seq: int, *, limit: int
    ) -> list[tuple[int, int]]:
        """after_seq 之后每条写入日志的 (seq, op 数)，按 seq 升序、最多 limit + 1 行。
        只读序号与 jsonb_array_length，不取正文：积压超限时不必把正文载入内存。"""
        rows = await self._session.execute(
            select(CanvasOp.seq, func.jsonb_array_length(CanvasOp.ops))
            .where(CanvasOp.canvas_id == canvas_id, CanvasOp.seq > after_seq)
            .order_by(CanvasOp.seq)
            .limit(limit + 1)
        )
        return [(seq, count) for seq, count in rows.all()]

    async def ops_after(
        self, canvas_id: uuid.UUID, after_seq: int, *, through_seq: int
    ) -> list[CanvasOp]:
        """after_seq < seq ≤ through_seq 的写入日志正文，按 seq 升序。

        through_seq 就是上界：调用方先用 ops_backlog_sizes 核过这段的行数与 op 总数，
        再以计数时看到的最后一条为上界取正文，两次拿到的是同一批行（写入在画布行锁下
        依次分配 seq，看得到 through_seq 时更小的 seq 都已提交）。"""
        rows = await self._session.scalars(
            select(CanvasOp)
            .where(
                CanvasOp.canvas_id == canvas_id,
                CanvasOp.seq > after_seq,
                CanvasOp.seq <= through_seq,
            )
            .order_by(CanvasOp.seq)
        )
        return list(rows)

    async def _reusable_results(
        self, canvas_id: uuid.UUID, node_ids: set[str]
    ) -> list[CanvasNodeRun]:
        """文档里每个节点最近一次成功（或沿用）的结果中仍可访问的那些：带有生成、生成未删且
        状态成功、产出作品非空且全部未删。最近一条不可访问就不带，不回退拿更早的。
        判定与画布状态投影共用 results.latest_result_records，复制只认成功的生成。"""
        records = await latest_result_records(
            self._session, canvas_id, node_ids, generation_statuses=COPY_GENERATION_STATUSES
        )
        return [r.record for r in records if r.result.usable]

    async def duplicate_canvas(self, canvas_id: uuid.UUID, actor: User) -> Canvas:
        """只有归属人能复制。新画布整份拷贝文档（节点 / 连线 id 不变），seq=0、不写写入日志、
        不推送；仍在文档里的节点把仍可访问的最近结果以 reused 带过去：只引用原生成，
        不新建生成、不复制作品、不计费、不自动运行。"""
        source = await self.owned(canvas_id, actor)
        snapshot = copy.deepcopy(source.snapshot)
        project_id = await resolve_active_or_default(self._session, source.project_id)
        now = _utcnow()
        clone = Canvas(
            owner_user_id=actor.id,
            title=copy_title(source.title),
            project_id=project_id,
            snapshot=snapshot,
            seq=0,
            schema_version=source.schema_version,
            # 复制出来的画布与原画布同一来源模版（第 4 批 spec §4.3）
            source_template_id=source.source_template_id,
            created_at=now,
            updated_at=now,
        )
        self._session.add(clone)
        await self._session.flush()
        nodes = snapshot.get("nodes") or {}
        carried = await self._reusable_results(source.id, set(nodes))
        if carried:
            run = CanvasRun(
                canvas_id=clone.id,
                owner_user_id=actor.id,
                trigger="copy",
                target_node_id=None,
                doc_seq=0,
                doc_snapshot=copy.deepcopy(snapshot),
                project_id=clone.project_id,
                status="succeeded",
                plan=[c.node_id for c in carried],
                created_at=now,
                finished_at=now,
            )
            self._session.add(run)
            await self._session.flush()
            for src in carried:
                self._session.add(
                    CanvasNodeRun(
                        run_id=run.id,
                        canvas_id=clone.id,
                        node_id=src.node_id,
                        node_name=str(nodes[src.node_id].get("name") or src.node_name),
                        attempt=None,
                        status="reused",
                        input_fingerprint=src.input_fingerprint,
                        resolved_request=src.resolved_request,
                        generation_id=src.generation_id,
                        reused_from_id=src.id,
                        created_at=now,
                        finished_at=now,
                    )
                )
        await self._session.commit()
        return clone
