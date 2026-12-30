"""画布模版库（第 4 批 spec §6 / §7 / §8，计划 C34–C36）：列表、详情、示例预览与全文、新建与应用、
重命名与删除。发布在 template_publish_service.py。

示例文件不在 assets 表（T-2），地址一律当场签同源 /objects/ 预签名地址（约 1 小时），不经
/api/v1/assets/{id}/card 一类接口。"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal, cast

from botocore.exceptions import ClientError
from pydantic import ValidationError
from sqlalchemy import and_, any_, case, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.canvas.assets import PLAYABLE_MEDIA
from app.canvas.context import model_tables
from app.canvas.doc import (
    DOC_SCHEMA_VERSION,
    count_flow_nodes,
    empty_snapshot,
    snapshot_nodes,
    snapshot_to_add_ops,
    thumbnail_of,
)
from app.canvas.eligibility import (
    OwnerFacts,
    can_maintain_template,
    load_owner_facts,
    owner_facts_of,
)
from app.canvas.model_catalog import resolve_node_model
from app.canvas.ops import apply_ops
from app.canvas.rules import (
    GENERATE_TYPES,
    MODULE_RULES,
    TEMPLATE_ORIGIN,
    AssetFact,
    WriteContext,
    asset_ids_in_snapshot,
    contains_nul,
)
from app.canvas.runs import CanvasBusy, find_active_run
from app.canvas.service import (
    TITLE_MAX,
    CanvasListRow,
    CanvasService,
    canvas_channel,
    clean_title,
    escape_like,
    thumbnail_source,
)
from app.canvas.sql_arrays import uuid_array
from app.canvas.template_apply import build_canvas_snapshot
from app.canvas.template_copy import copy_all, discard_within_budget
from app.canvas.template_errors import (
    CANVAS_NOT_EMPTY,
    EDIT_VERSION_CONFLICT,
    EXAMPLE_GONE,
    MAINTAIN_VERSION_CONFLICT,
    TEMPLATE_GONE,
    TEMPLATE_NO_NODES,
    TEMPLATE_NODE_LIMIT,
    TEMPLATE_READONLY,
    CanvasNotEmpty,
    TemplateChanged,
    TemplateInvalid,
    TemplateNotFound,
    TemplateReadonly,
    TemplateVersionConflict,
    clean_template_title,
)
from app.canvas.template_import import TemplateImport, plan_import, recheck_inputs
from app.canvas.template_publish import drop_dangling_asset_markers, pick_cover
from app.infra.object_storage import ObjectStorage
from app.models import (
    Canvas,
    CanvasOp,
    CanvasTemplate,
    CanvasTemplateAsset,
    TeamPrimary,
    TeamSecondary,
    User,
)
from app.models.base import _utcnow
from app.observability.events import Event, EventBus
from app.schemas.asset import AssetTextOut
from app.schemas.canvas import CanvasAssetPreviewOut, CanvasThumbnailOut
from app.schemas.canvas_templates import (
    AdminCanvasTemplateItemOut,
    AdminTemplateEditorOut,
    AdminTemplateOwnerOut,
    CanvasTemplateCoverOut,
    CanvasTemplateDetailOut,
    CanvasTemplateExampleOut,
    CanvasTemplateListItemOut,
    CanvasTemplateOwnerOut,
    TemplateModelIssue,
)
from app.services.asset_service import DEFAULT_URL_TTL_SECONDS
from app.services.audit_service import write_audit
from app.services.display_names import resolve_display_name
from app.settings import Settings

log = logging.getLogger(__name__)

TemplateScope = Literal["all", "mine"]
AdminTemplateScope = Literal["all", "manageable"]
_COVER_MEDIA = ("image", "video")
# 示例在最前（按清单顺序），其次系统模版（E10），再按更新时间（计划 C61）
_LIBRARY_ORDER = (
    CanvasTemplate.builtin_key.is_not(None).desc(),
    CanvasTemplate.builtin_order.asc().nulls_last(),
    CanvasTemplate.owner_user_id.is_(None).desc(),
    CanvasTemplate.updated_at.desc(),
    CanvasTemplate.id.desc(),
)


@dataclass(frozen=True)
class TemplateListRow:
    id: uuid.UUID
    title: str
    owner_user_id: uuid.UUID | None
    owner_name: str | None
    owner_en_name: str | None
    owner_status: str | None
    owner_primary_team_id: uuid.UUID | None
    version: int
    updated_at: datetime
    node_count: int
    cover_media: str | None
    cover_key: str | None
    cover_thumb_key: str | None
    cover_card_key: str | None
    cover_duration: float | None
    own_source_canvas_id: uuid.UUID | None
    thumbnail_source: dict[str, Any] | None
    builtin_key: str | None


@dataclass(frozen=True)
class TemplateApplyOutcome:
    seq: int
    client_op_id: str
    ops: list[dict[str, Any]]
    template_id: uuid.UUID


@dataclass(frozen=True)
class AdminTemplateRow:
    id: uuid.UUID
    title: str
    owner: OwnerFacts | None
    owner_name: str | None
    owner_en_name: str | None
    primary_team_label: str | None
    secondary_team_label: str | None
    version: int
    updated_at: datetime
    editor_id: uuid.UUID | None
    editor_name: str | None
    editor_en_name: str | None
    builtin_key: str | None


def template_model_issues(
    snapshot: Any,
    enabled: Mapping[str, Mapping[str, Any]],
    visible_ids: frozenset[str],
) -> dict[str, TemplateModelIssue]:
    """按查看者的模型权限算每个生成节点的模型问题（spec §6.2 / D5）；没有问题的不出现。"""
    nodes = snapshot.get("nodes") if isinstance(snapshot, Mapping) else None
    out: dict[str, TemplateModelIssue] = {}
    for node_id, node in nodes.items() if isinstance(nodes, Mapping) else []:
        if isinstance(node, Mapping) and node.get("type") in GENERATE_TYPES:
            issue = resolve_node_model(node, enabled, visible_ids).issue
            if issue is not None:
                out[str(node_id)] = cast(TemplateModelIssue, issue)
    return out


def examples_out(raw: Any) -> dict[str, CanvasTemplateExampleOut]:
    """模版的示例映射；形状不对的项跳过（脏数据不让详情接口出错）。"""
    out: dict[str, CanvasTemplateExampleOut] = {}
    for node_id, item in raw.items() if isinstance(raw, Mapping) else []:
        if not isinstance(item, Mapping):
            continue
        try:
            out[str(node_id)] = CanvasTemplateExampleOut.model_validate(
                {
                    "asset_id": item.get("asset_id"),
                    "media": item.get("media"),
                    "generated_at": item.get("generated_at"),
                }
            )
        except ValidationError:
            continue
    return out


def _node_type(nodes: Mapping[str, Any], node_id: str) -> Any:
    node = nodes.get(node_id)
    return node.get("type") if isinstance(node, Mapping) else None


def row_owner(row: TemplateListRow) -> OwnerFacts | None:
    """列表行里的归属人当前身份；系统模版为空。"""
    if row.owner_user_id is None or row.owner_status is None:
        return None
    return OwnerFacts(row.owner_user_id, row.owner_status, row.owner_primary_team_id)


class CanvasTemplateService:
    def __init__(
        self, session: AsyncSession, settings: Settings, storage: ObjectStorage, bus: EventBus
    ) -> None:
        self._session = session
        self._settings = settings
        self._storage = storage
        self._bus = bus
        self._canvases = CanvasService(session, bus, settings)

    async def _signed(self, key: str | None) -> str | None:
        if key is None:
            return None
        return await self._storage.create_presigned_download_url(
            key, expires_in=DEFAULT_URL_TTL_SECONDS
        )

    # ---- 列表 ----
    async def list_templates(
        self, viewer: User, *, scope: TemplateScope, q: str | None, offset: int, limit: int
    ) -> tuple[list[TemplateListRow], int | None]:
        needle = (q or "").strip()
        # 名称最长 60 字、不含 NUL：超长或带 NUL 的搜索词不可能命中，直接返回空
        if len(needle) > TITLE_MAX or contains_nul(needle):
            return [], None
        owner = aliased(User)
        cover = aliased(CanvasTemplateAsset)
        source = aliased(Canvas)
        stmt = (
            select(
                CanvasTemplate.id,
                CanvasTemplate.title,
                CanvasTemplate.owner_user_id,
                owner.name.label("owner_name"),
                owner.en_name.label("owner_en_name"),
                owner.status.label("owner_status"),
                owner.primary_team_id.label("owner_primary_team_id"),
                CanvasTemplate.version,
                CanvasTemplate.updated_at,
                CanvasTemplate.node_count,
                CanvasTemplate.cover_media,
                cover.storage_key.label("cover_key"),
                cover.thumbnail_storage_key.label("cover_thumb_key"),
                cover.card_preview_storage_key.label("cover_card_key"),
                cover.duration_seconds.label("cover_duration"),
                source.id.label("own_source_canvas_id"),
                CanvasTemplate.builtin_key,
                # 有封面的行不画流程缩略图（item_out 也只在没有封面时用它），这里就不在库里聚合
                case(
                    (
                        and_(
                            cover.id.is_not(None),
                            CanvasTemplate.cover_media.in_(_COVER_MEDIA),
                        ),
                        None,
                    ),
                    else_=thumbnail_source(CanvasTemplate.snapshot, CanvasTemplate),
                ).label("thumbnail_source"),
            )
            .outerjoin(owner, owner.id == CanvasTemplate.owner_user_id)
            .outerjoin(
                cover,
                and_(
                    cover.id == CanvasTemplate.cover_asset_id,
                    cover.template_id == CanvasTemplate.id,
                ),
            )
            .outerjoin(
                source,
                and_(
                    source.id == CanvasTemplate.source_canvas_id,
                    source.owner_user_id == viewer.id,
                    source.deleted_at.is_(None),
                ),
            )
            .where(CanvasTemplate.deleted_at.is_(None))
        )
        if scope == "mine":
            stmt = stmt.where(CanvasTemplate.owner_user_id == viewer.id)
        if needle:
            stmt = stmt.where(CanvasTemplate.title.ilike(f"%{escape_like(needle)}%", escape="\\"))
        stmt = stmt.order_by(*_LIBRARY_ORDER).offset(offset).limit(limit + 1)
        rows = (await self._session.execute(stmt)).all()
        next_offset = offset + limit if len(rows) > limit else None
        return [
            TemplateListRow(
                id=r.id,
                title=r.title,
                owner_user_id=r.owner_user_id,
                owner_name=r.owner_name,
                owner_en_name=r.owner_en_name,
                owner_status=r.owner_status,
                owner_primary_team_id=r.owner_primary_team_id,
                version=r.version,
                updated_at=r.updated_at,
                node_count=r.node_count,
                cover_media=r.cover_media,
                cover_key=r.cover_key,
                cover_thumb_key=r.cover_thumb_key,
                cover_card_key=r.cover_card_key,
                cover_duration=float(r.cover_duration) if r.cover_duration is not None else None,
                own_source_canvas_id=r.own_source_canvas_id,
                thumbnail_source=r.thumbnail_source,
                builtin_key=r.builtin_key,
            )
            for r in rows[:limit]
        ], next_offset

    async def _cover(
        self,
        media: str | None,
        key: str | None,
        thumb_key: str | None,
        card_key: str | None,
        duration: float | None,
    ) -> CanvasTemplateCoverOut | None:
        if media not in _COVER_MEDIA or key is None:
            return None
        card, thumb = await asyncio.gather(self._signed(card_key), self._signed(thumb_key))
        if media == "video":
            return CanvasTemplateCoverOut(
                media="video",
                poster_url=card or thumb,
                video_url=await self._signed(key),
                duration_seconds=duration,
            )
        return CanvasTemplateCoverOut(
            media="image", poster_url=card or thumb or await self._signed(key)
        )

    async def item_out(
        self, row: TemplateListRow, viewer: User, *, viewer_pilot: bool
    ) -> CanvasTemplateListItemOut:
        is_example = row.builtin_key is not None
        can_maintain = can_maintain_template(
            viewer, row_owner(row), viewer_pilot=viewer_pilot, is_example=is_example
        )
        cover = await self._cover(
            row.cover_media,
            row.cover_key,
            row.cover_thumb_key,
            row.cover_card_key,
            row.cover_duration,
        )
        return CanvasTemplateListItemOut(
            id=row.id,
            title=row.title,
            is_system=row.owner_user_id is None and not is_example,
            is_example=is_example,
            owner=(
                CanvasTemplateOwnerOut(
                    id=row.owner_user_id,
                    name=resolve_display_name(row.owner_name or "", row.owner_en_name),
                )
                if row.owner_user_id is not None
                else None
            ),
            is_mine=row.owner_user_id == viewer.id,
            can_maintain=can_maintain,
            source_canvas_id=row.own_source_canvas_id if can_maintain else None,
            version=row.version,
            updated_at=row.updated_at,
            node_count=row.node_count,
            cover=cover,
            thumbnail=(
                CanvasThumbnailOut.model_validate(thumbnail_of(row.thumbnail_source))
                if cover is None
                else None
            ),
        )

    # ---- 详情 ----
    async def get_live(self, template_id: uuid.UUID) -> CanvasTemplate:
        """未删除的模版；不存在或已删一律 TemplateNotFound（路由 404「这个模版已经删除了」）。"""
        template: CanvasTemplate | None = await self._session.scalar(
            select(CanvasTemplate)
            .where(CanvasTemplate.id == template_id, CanvasTemplate.deleted_at.is_(None))
            .execution_options(populate_existing=True)
        )
        if template is None:
            raise TemplateNotFound(TEMPLATE_GONE)
        return template

    async def detail(
        self, template_id: uuid.UUID, viewer: User, *, viewer_pilot: bool
    ) -> CanvasTemplateDetailOut:
        template = await self.get_live(template_id)
        owner = (
            await self._session.get(User, template.owner_user_id)
            if template.owner_user_id is not None
            else None
        )
        is_example = template.builtin_key is not None
        can_maintain = can_maintain_template(
            viewer, owner_facts_of(owner), viewer_pilot=viewer_pilot, is_example=is_example
        )
        source_canvas_id: uuid.UUID | None = None
        if can_maintain and template.source_canvas_id is not None:
            source_canvas_id = await self._session.scalar(
                select(Canvas.id).where(
                    Canvas.id == template.source_canvas_id,
                    Canvas.owner_user_id == viewer.id,
                    Canvas.deleted_at.is_(None),
                )
            )
        enabled, visible = await model_tables(self._session, self._settings, viewer)
        return CanvasTemplateDetailOut(
            id=template.id,
            title=template.title,
            version=template.version,
            is_system=template.owner_user_id is None and not is_example,
            is_example=is_example,
            owner=(
                CanvasTemplateOwnerOut(
                    id=owner.id, name=resolve_display_name(owner.name, owner.en_name)
                )
                if owner is not None
                else None
            ),
            is_mine=template.owner_user_id == viewer.id,
            can_maintain=can_maintain,
            source_canvas_id=source_canvas_id,
            updated_at=template.updated_at,
            node_count=template.node_count,
            snapshot=template.snapshot,
            examples=examples_out(template.examples),
            model_issues=template_model_issues(template.snapshot, enabled, visible),
        )

    # ---- 套用（spec §7.1）----
    async def instantiate(
        self,
        template_id: uuid.UUID,
        actor: User,
        *,
        version: int,
        title: str | None,
        project_id: uuid.UUID | None,
    ) -> Canvas:
        """通过模版新建画布：归属当前用户，初始文档 = 变换结果（seq=0，不写写入日志、不推送），
        记来源模版；不建运行、不自动运行。"""
        template = await self.get_live(template_id)
        if template.version != version:
            raise TemplateChanged(template.id)
        clean = template.title if title is None or not title.strip() else clean_title(title)
        resolved = await self._canvases.active_project_id(project_id)
        imported = await plan_import(
            self._session,
            template_id=template_id,
            snapshot=template.snapshot,
            owner_id=actor.id,
            project_id=resolved,
        )
        snapshot, _ops = build_canvas_snapshot(
            template.snapshot,
            max_nodes=self._settings.canvas_max_nodes,
            asset_ids=imported.mapping,
            assets=imported.facts,
        )
        now = _utcnow()
        canvas = Canvas(
            owner_user_id=actor.id,
            title=clean,
            project_id=resolved,
            snapshot=snapshot,
            seq=0,
            schema_version=DOC_SCHEMA_VERSION,
            source_template_id=template_id,
            created_at=now,
            updated_at=now,
        )
        # 先结束只读事务；最长 120 秒的对象复制不占画布行锁和数据库连接。
        await self._session.commit()
        await copy_all(self._storage, imported.jobs)
        try:
            await self._recheck_import(template_id, version, imported)
            self._session.add_all([*imported.rows, canvas])
            await self._session.commit()
        except BaseException:
            await self._discard_import(imported, actor)
            raise
        return canvas

    async def canvas_row(self, canvas: Canvas) -> CanvasListRow:
        """新画布的列表行（新建入口的响应用）。"""
        return await self._canvases.row_of(canvas)

    async def apply(
        self, canvas_id: uuid.UUID, actor: User, *, template_id: uuid.UUID, version: int
    ) -> TemplateApplyOutcome:
        """在空白画布应用模版：变换在锁外；取画布行锁后只认「没有任何节点、没有进行中的运行」，
        以写入者 system:template 写一次（seq+1、写入日志、推送给其他页签）；保留画布 id、名称、
        业务项目；不自动运行。"""
        template = await self.get_live(template_id)
        if template.version != version:
            raise TemplateChanged(template.id)
        initial_canvas = await self._canvases.owned(canvas_id, actor)
        imported = await plan_import(
            self._session,
            template_id=template_id,
            snapshot=template.snapshot,
            owner_id=actor.id,
            project_id=initial_canvas.project_id,
        )
        snapshot, ops = build_canvas_snapshot(
            template.snapshot,
            max_nodes=self._settings.canvas_max_nodes,
            asset_ids=imported.mapping,
            assets=imported.facts,
        )
        await self._session.commit()
        await copy_all(self._storage, imported.jobs)
        try:
            await self._recheck_import(template_id, version, imported)
            canvas = await self._canvases.owned(canvas_id, actor, lock=True)
            nodes = canvas.snapshot.get("nodes") if isinstance(canvas.snapshot, dict) else None
            if isinstance(nodes, dict) and nodes:
                raise CanvasNotEmpty(CANVAS_NOT_EMPTY)
            if await find_active_run(self._session, canvas.id) is not None:
                raise CanvasBusy()
            # 项目可能在复制期间改变；落库素材始终归属锁内认定的目标画布项目。
            for row in imported.rows:
                row.project_id = canvas.project_id
            canvas.seq += 1
            canvas.snapshot = snapshot
            canvas.schema_version = DOC_SCHEMA_VERSION
            canvas.updated_at = _utcnow()
            canvas.source_template_id = template_id
            seq = canvas.seq
            client_op_id = f"template-{uuid.uuid4().hex}"
            self._session.add_all(imported.rows)
            self._session.add(
                CanvasOp(
                    canvas_id=canvas.id,
                    seq=seq,
                    origin=TEMPLATE_ORIGIN,
                    client_op_id=client_op_id,
                    ops=ops,
                    result={"rejected": []},
                )
            )
            await self._session.commit()
        except BaseException:
            await self._discard_import(imported, actor)
            raise
        try:
            await self._bus.publish(
                canvas_channel(canvas.id),
                Event(
                    type="ops",
                    payload={
                        "seq": seq,
                        "origin": TEMPLATE_ORIGIN,
                        "client_op_id": client_op_id,
                        "ops": ops,
                    },
                ),
            )
        except Exception as exc:
            # 已经落库；漏掉的这条由客户端带 Last-Event-ID 重连时补放
            log.warning("canvas template apply publish failed canvas_id=%s: %s", canvas.id, exc)
        return TemplateApplyOutcome(
            seq=seq, client_op_id=client_op_id, ops=ops, template_id=template_id
        )

    async def _recheck_import(
        self, template_id: uuid.UUID, version: int, imported: TemplateImport
    ) -> None:
        # 复制后短暂持有模版共享锁，直至 Asset 与画布一起提交，防版本／删除复查后的竞态。
        template = await self._session.scalar(
            select(CanvasTemplate)
            .where(CanvasTemplate.id == template_id, CanvasTemplate.deleted_at.is_(None))
            .with_for_update(read=True)
            .execution_options(populate_existing=True)
        )
        if template is None:
            raise TemplateNotFound(TEMPLATE_GONE)
        if template.version != version:
            raise TemplateChanged(template_id)
        await recheck_inputs(self._session, template_id, imported)

    async def _discard_import(self, imported: TemplateImport, actor: User) -> None:
        try:
            await self._session.rollback()
        except Exception as exc:
            log.warning("canvas template import rollback failed: %r", exc)
        await discard_within_budget(self._storage, [job.target_key for job in imported.jobs])
        # rollback 会过期身份行；409 最新详情仍需使用该身份。
        try:
            await self._session.refresh(actor)
        except Exception as exc:
            log.warning("canvas template import identity refresh failed: %r", exc)

    # ---- 示例预览与全文 ----
    async def asset_previews(
        self, template: CanvasTemplate, asset_ids: list[uuid.UUID]
    ) -> list[CanvasAssetPreviewOut]:
        """按请求顺序去重；只解析本模版的示例文件（他人 / 别的模版的 id 一律不可用）；生成 id 恒空
        （spec §5.4）；图片也给原图地址，完整预览直接用（C34）。"""
        ordered = list(dict.fromkeys(asset_ids))
        rows = (
            await self._session.scalars(
                select(CanvasTemplateAsset).where(
                    CanvasTemplateAsset.template_id == template.id,
                    CanvasTemplateAsset.id == any_(uuid_array(ordered)),
                )
            )
        ).all()
        by_id = {row.id: row for row in rows}
        out: list[CanvasAssetPreviewOut] = []
        for asset_id in ordered:
            row = by_id.get(asset_id)
            if row is None:
                out.append(CanvasAssetPreviewOut(asset_id=asset_id, available=False))
                continue
            card, thumb, media = await asyncio.gather(
                self._signed(row.card_preview_storage_key),
                self._signed(row.thumbnail_storage_key),
                self._signed(row.storage_key if row.media in PLAYABLE_MEDIA | {"image"} else None),
            )
            out.append(
                CanvasAssetPreviewOut(
                    asset_id=row.id,
                    available=True,
                    media=row.media,
                    mime_type=row.mime_type,
                    width=row.width,
                    height=row.height,
                    duration_seconds=(
                        float(row.duration_seconds) if row.duration_seconds is not None else None
                    ),
                    card_url=card,
                    thumb_url=thumb,
                    media_url=media,
                    name=row.name,
                    text_excerpt=row.text_excerpt,
                    generation_id=None,
                )
            )
        return out

    async def asset_text(self, template: CanvasTemplate, asset_id: uuid.UUID) -> AssetTextOut:
        """文本示例全文：读模版自己复制的文本对象（D38：截断标记恒为假）。"""
        row: CanvasTemplateAsset | None = await self._session.scalar(
            select(CanvasTemplateAsset).where(
                CanvasTemplateAsset.id == asset_id,
                CanvasTemplateAsset.template_id == template.id,
                CanvasTemplateAsset.media == "text",
            )
        )
        if row is None:
            raise TemplateNotFound(EXAMPLE_GONE)
        try:
            data = await self._storage.get_object_bytes(row.storage_key)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                raise TemplateNotFound(EXAMPLE_GONE) from exc
            raise
        text = data.decode("utf-8", errors="replace")
        return AssetTextOut(text=text, char_count=len(text), truncated=False)

    # ---- 维护（spec §8.4）----
    async def maintained(
        self, template_id: uuid.UUID, actor: User, *, lock: bool, actor_pilot: bool
    ) -> CanvasTemplate:
        """当前用户能维护的、未删除的模版；不能维护与不存在一律 TemplateNotFound（防探测）。
        维护权按 can_maintain_template（spec §10.1：归属人分支过试点、管理员分支不过）。
        示例谁都不能改，单独报 TemplateReadonly（路由 403，spec 2026-10-07 §7 / X-6）。"""
        stmt = (
            select(CanvasTemplate)
            .where(CanvasTemplate.id == template_id, CanvasTemplate.deleted_at.is_(None))
            .execution_options(populate_existing=True)
        )
        if lock:
            stmt = stmt.with_for_update()
        template: CanvasTemplate | None = await self._session.scalar(stmt)
        if template is not None and template.builtin_key is not None:
            await self._session.commit()  # 释放可能拿到的行锁
            raise TemplateReadonly(TEMPLATE_READONLY)
        owner = (
            await load_owner_facts(self._session, template.owner_user_id)
            if template is not None
            else None
        )
        if template is None or not can_maintain_template(
            actor, owner, viewer_pilot=actor_pilot, is_example=False
        ):
            await self._session.commit()  # 释放可能拿到的行锁
            raise TemplateNotFound(TEMPLATE_GONE)
        return template

    async def rename(
        self,
        template_id: uuid.UUID,
        actor: User,
        *,
        title: str,
        version: int,
        actor_pilot: bool,
    ) -> CanvasTemplate:
        clean = clean_template_title(title)
        template = await self.maintained(template_id, actor, lock=True, actor_pilot=actor_pilot)
        if template.version != version:
            await self._session.commit()
            raise TemplateVersionConflict(MAINTAIN_VERSION_CONFLICT)
        before = {"title": template.title, "version": template.version}
        template.title = clean
        template.version += 1
        template.last_edited_by = actor.id
        template.updated_at = _utcnow()
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="canvas_template.rename",
            target_type="canvas_template",
            target_id=str(template.id),
            before=before,
            after={"title": template.title, "version": template.version},
        )
        await self._session.commit()
        return template

    async def delete(self, template_id: uuid.UUID, actor: User, *, actor_pilot: bool) -> None:
        """软删：示例文件与行保留（spec §5.7）；已用它创建的画布不受影响。"""
        template = await self.maintained(template_id, actor, lock=True, actor_pilot=actor_pilot)
        before = {
            "title": template.title,
            "version": template.version,
            "owner_user_id": str(template.owner_user_id) if template.owner_user_id else None,
        }
        template.deleted_at = _utcnow()
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="canvas_template.delete",
            target_type="canvas_template",
            target_id=str(template.id),
            before=before,
        )
        await self._session.commit()

    # ---- 编辑器保存（spec §9，计划 C41）----
    async def save(
        self,
        template_id: uuid.UUID,
        actor: User,
        *,
        version: int,
        title: str,
        snapshot: dict[str, Any],
        removed_examples: list[str],
        actor_pilot: bool,
    ) -> CanvasTemplate:
        """整份文档当成「对空文档的一次整份写入」走写入规则（写入者 system:template）；
        示例随节点删除或显式移除去掉，封面重算，版本 +1；
        归属人、源画布、最近发布时间不变。不跑生成。

        素材事实表只收「保存前的线上快照里已经引用的」本模版文件（E7：只能移除，不能新增或替换）：
        示例结果文件、已被移除待清理的旧副本、别处的素材都不在表里，规则一律报 asset_not_owned。"""
        clean = clean_template_title(title)
        template = await self.maintained(template_id, actor, lock=True, actor_pilot=actor_pilot)
        if template.version != version:
            await self._session.commit()  # 释放行锁
            raise TemplateVersionConflict(EDIT_VERSION_CONFLICT)
        # 空 / 结构不对的文档与超限文档在跑规则前就拒：不把模版清空，也不逐个回报超限节点
        count, limit = len(snapshot_nodes(snapshot)), self._settings.canvas_max_nodes
        if count == 0 or count > limit:
            await self._session.commit()
            raise TemplateInvalid(
                [], TEMPLATE_NO_NODES if count == 0 else TEMPLATE_NODE_LIMIT.format(limit=limit)
            )
        in_use = [uuid.UUID(raw) for raw in asset_ids_in_snapshot(template.snapshot)]
        owned = (
            await self._session.execute(
                select(CanvasTemplateAsset.id, CanvasTemplateAsset.media).where(
                    CanvasTemplateAsset.template_id == template.id,
                    CanvasTemplateAsset.id == any_(uuid_array(in_use)),
                )
            )
        ).all()
        result = apply_ops(
            empty_snapshot(),
            snapshot_to_add_ops(snapshot),
            origin=TEMPLATE_ORIGIN,
            rules=MODULE_RULES,
            context=WriteContext(
                assets={
                    str(asset_id): AssetFact(kind=media, owned=True) for asset_id, media in owned
                },
                max_nodes=self._settings.canvas_max_nodes,
                template_write=True,
            ),
        )
        if result.rejected:
            await self._session.commit()
            raise TemplateInvalid([(r.index, r.reason) for r in result.rejected])
        saved = drop_dangling_asset_markers(result.snapshot)
        nodes = snapshot_nodes(saved)
        previous = snapshot_nodes(template.snapshot)
        dropped = set(removed_examples)
        # 示例只跟着「同 id、同类型」的生成节点走：换了类型（如图片 → 视频）不算同一个节点
        examples = {
            node_id: item
            for node_id, item in (template.examples or {}).items()
            if node_id not in dropped
            and _node_type(nodes, node_id) in GENERATE_TYPES
            and _node_type(nodes, node_id) == _node_type(previous, node_id)
        }
        cover_id, cover_media = pick_cover(saved, examples)
        before = {
            "title": template.title,
            "version": template.version,
            "node_count": template.node_count,
        }
        template.title = clean
        template.snapshot = saved
        template.schema_version = DOC_SCHEMA_VERSION
        template.examples = examples
        template.cover_asset_id = uuid.UUID(cover_id) if cover_id else None
        template.cover_media = cover_media
        template.node_count = count_flow_nodes(saved)
        template.version += 1
        template.last_edited_by = actor.id
        template.updated_at = _utcnow()
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="canvas_template.edit",
            target_type="canvas_template",
            target_id=str(template.id),
            before=before,
            after={
                "title": template.title,
                "version": template.version,
                "node_count": template.node_count,
                "owner_user_id": str(template.owner_user_id) if template.owner_user_id else None,
            },
        )
        await self._session.commit()
        return template

    # ---- 管理中心（spec §10.2，计划 C42）----
    async def admin_list(
        self,
        viewer: User,
        *,
        q: str | None,
        owner_q: str | None,
        scope: AdminTemplateScope,
        offset: int,
        limit: int,
        viewer_pilot: bool,
    ) -> tuple[list[AdminTemplateRow], int | None]:
        """名称 / 归属人搜索、「全部 / 我可管理的」；排序同模版库（示例、系统模版在前）。
        「我可管理的」在 SQL 里按 can_maintain_template 同口径过滤，逐行的 can_maintain
        再由 admin_item_out 算一遍。"""
        needle = (q or "").strip()
        owner_needle = (owner_q or "").strip()
        if any(len(s) > TITLE_MAX or contains_nul(s) for s in (needle, owner_needle)):
            return [], None
        owner = aliased(User)
        editor = aliased(User)
        stmt = (
            select(
                CanvasTemplate.id,
                CanvasTemplate.title,
                CanvasTemplate.owner_user_id,
                owner.status.label("owner_status"),
                owner.primary_team_id.label("owner_primary_team_id"),
                owner.name.label("owner_name"),
                owner.en_name.label("owner_en_name"),
                TeamPrimary.name.label("primary_team_label"),
                TeamSecondary.name.label("secondary_team_label"),
                CanvasTemplate.version,
                CanvasTemplate.updated_at,
                editor.id.label("editor_id"),
                editor.name.label("editor_name"),
                editor.en_name.label("editor_en_name"),
                CanvasTemplate.builtin_key,
            )
            .outerjoin(owner, owner.id == CanvasTemplate.owner_user_id)
            .outerjoin(TeamPrimary, TeamPrimary.id == owner.primary_team_id)
            .outerjoin(TeamSecondary, TeamSecondary.id == owner.secondary_team_id)
            .outerjoin(editor, editor.id == CanvasTemplate.last_edited_by)
            .where(CanvasTemplate.deleted_at.is_(None))
        )
        if needle:
            stmt = stmt.where(CanvasTemplate.title.ilike(f"%{escape_like(needle)}%", escape="\\"))
        if owner_needle:
            like = f"%{escape_like(owner_needle)}%"
            stmt = stmt.where(
                or_(owner.name.ilike(like, escape="\\"), owner.en_name.ilike(like, escape="\\"))
            )
        if scope == "manageable":
            stmt = stmt.where(CanvasTemplate.builtin_key.is_(None))  # 示例谁都不能维护
            if viewer.role != "system_admin":
                in_team = (
                    and_(
                        owner.status == "active",
                        owner.primary_team_id.is_not(None),
                        owner.primary_team_id == viewer.managed_primary_team_id,
                    )
                    if viewer.role == "team_admin" and viewer.managed_primary_team_id is not None
                    else false()
                )
                own = CanvasTemplate.owner_user_id == viewer.id if viewer_pilot else false()
                stmt = stmt.where(or_(in_team, own))
        stmt = stmt.order_by(*_LIBRARY_ORDER).offset(offset).limit(limit + 1)
        rows = (await self._session.execute(stmt)).all()
        next_offset = offset + limit if len(rows) > limit else None
        return [
            AdminTemplateRow(
                id=r.id,
                title=r.title,
                owner=(
                    OwnerFacts(r.owner_user_id, r.owner_status, r.owner_primary_team_id)
                    if r.owner_user_id is not None and r.owner_status is not None
                    else None
                ),
                owner_name=r.owner_name,
                owner_en_name=r.owner_en_name,
                primary_team_label=r.primary_team_label,
                secondary_team_label=r.secondary_team_label,
                version=r.version,
                updated_at=r.updated_at,
                editor_id=r.editor_id,
                editor_name=r.editor_name,
                editor_en_name=r.editor_en_name,
                builtin_key=r.builtin_key,
            )
            for r in rows[:limit]
        ], next_offset

    def admin_item_out(
        self, row: AdminTemplateRow, viewer: User, *, viewer_pilot: bool
    ) -> AdminCanvasTemplateItemOut:
        is_example = row.builtin_key is not None
        return AdminCanvasTemplateItemOut(
            id=row.id,
            title=row.title,
            is_system=row.owner is None and not is_example,
            is_example=is_example,
            owner=(
                AdminTemplateOwnerOut(
                    id=row.owner.id,
                    name=resolve_display_name(row.owner_name or "", row.owner_en_name),
                    primary_team_label=row.primary_team_label,
                    secondary_team_label=row.secondary_team_label,
                )
                if row.owner is not None
                else None
            ),
            version=row.version,
            updated_at=row.updated_at,
            last_editor=(
                None
                if row.editor_id is None
                else AdminTemplateEditorOut(
                    id=row.editor_id,
                    name=resolve_display_name(row.editor_name or "", row.editor_en_name),
                )
            ),
            can_maintain=can_maintain_template(
                viewer, row.owner, viewer_pilot=viewer_pilot, is_example=is_example
            ),
        )
