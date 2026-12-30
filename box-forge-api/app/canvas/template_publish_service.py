"""发布模版（第 4 批 spec §5.2 / §5.3，计划 C32 / C33 / C37）：发布弹窗数据与确认发布。"""

from __future__ import annotations

import asyncio
import logging
import uuid
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy import any_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.assets import media_urls_of
from app.canvas.doc import count_flow_nodes
from app.canvas.eligibility import can_maintain_template, load_owner_facts
from app.canvas.service import CanvasService
from app.canvas.sql_arrays import uuid_array
from app.canvas.template_copy import (
    NewTemplateAsset,
    copy_all,
    discard_within_budget,
    plan_copies,
)
from app.canvas.template_errors import (
    CANVAS_EMPTY,
    PUBLISH_VERSION_CONFLICT,
    SYSTEM_ONLY,
    TEMPLATE_UNAVAILABLE,
    CanvasEmpty,
    PublishStale,
    SystemTemplateForbidden,
    TemplateUnavailable,
    TemplateVersionConflict,
    clean_template_title,
)
from app.canvas.template_material import PublishMaterial, SourceAsset, collect_material
from app.canvas.template_publish import pick_cover, rewrite_assets
from app.infra.object_storage import ObjectStorage
from app.models import Canvas, CanvasTemplate, CanvasTemplateAsset, User
from app.models.base import _utcnow
from app.observability.events import EventBus
from app.schemas.canvas import CanvasAssetPreviewOut
from app.schemas.canvas_templates import (
    TargetStatus,
    TemplatePublishPreviewOut,
    TemplatePublishTargetOut,
    TemplateSkippedResultOut,
)
from app.services.audit_service import write_audit
from app.settings import Settings

log = logging.getLogger(__name__)


class _ReusedCopyGoneError(Exception):
    """读到的旧副本在复制期间被正常清理；回滚后刷新公开清单，再请作者确认。"""


@dataclass(frozen=True)
class PublishTarget:
    template: CanvasTemplate
    status: TargetStatus


@dataclass(frozen=True)
class PublishPreview:
    canvas: Canvas
    material: PublishMaterial
    target: PublishTarget | None


@dataclass(frozen=True)
class PublishRequest:
    mode: Literal["new", "update"]
    title: str
    template_id: uuid.UUID | None
    template_version: int | None
    assets_digest: str
    as_system: bool


@dataclass(frozen=True)
class PublishOutcome:
    template_id: uuid.UUID
    version: int
    title: str
    created: bool


async def original_template(session: AsyncSession, canvas_id: uuid.UUID) -> CanvasTemplate | None:
    """画布的「原模版」（T-8）：以它为源、最近一次从它发布或更新的那个，含已删除的。"""
    template: CanvasTemplate | None = await session.scalar(
        select(CanvasTemplate)
        .where(CanvasTemplate.source_canvas_id == canvas_id)
        .order_by(
            CanvasTemplate.last_published_at.desc().nulls_last(), CanvasTemplate.created_at.desc()
        )
        .limit(1)
        .execution_options(populate_existing=True)
    )
    return template


async def target_status(
    session: AsyncSession, template: CanvasTemplate, actor: User
) -> TargetStatus:
    """原模版的状态。发布接口本身要过试点准入，所以发布人恒在试点内（viewer_pilot=True）。"""
    if template.deleted_at is not None:
        return "deleted"
    owner = await load_owner_facts(session, template.owner_user_id)
    if not can_maintain_template(
        actor, owner, viewer_pilot=True, is_example=template.builtin_key is not None
    ):
        return "not_maintainable"
    return "updatable"


async def _asset_preview(storage: ObjectStorage, asset: SourceAsset) -> CanvasAssetPreviewOut:
    """公开素材的预览卡：用收集素材时已读到的行，不再查一次库；地址同节点素材预览（同源）。"""
    card, thumb, media = await media_urls_of(
        storage,
        asset_id=asset.id,
        kind=asset.media,
        storage_key=asset.storage_key,
        thumbnail_storage_key=asset.thumbnail_storage_key,
        card_preview_storage_key=asset.card_preview_storage_key,
    )
    return CanvasAssetPreviewOut(
        asset_id=uuid.UUID(asset.id),
        available=True,
        media=asset.media,
        mime_type=asset.mime_type,
        width=asset.width,
        height=asset.height,
        duration_seconds=asset.duration_seconds,
        card_url=card,
        thumb_url=thumb,
        media_url=media,
        name=asset.name,
        text_excerpt=asset.text_excerpt,
        generation_id=asset.generation_id,
    )


class TemplatePublishService:
    def __init__(
        self, session: AsyncSession, settings: Settings, storage: ObjectStorage, bus: EventBus
    ) -> None:
        self._session = session
        self._settings = settings
        self._storage = storage
        self._canvases = CanvasService(session, bus, settings)

    async def _target(self, canvas: Canvas, actor: User) -> PublishTarget | None:
        template = await original_template(self._session, canvas.id)
        if template is None:
            return None
        return PublishTarget(template, await target_status(self._session, template, actor))

    async def preview(self, canvas_id: uuid.UUID, actor: User) -> PublishPreview:
        """只有归属人（他人、只读查看的管理员一律 CanvasNotFound）。"""
        canvas = await self._canvases.owned(canvas_id, actor)
        material = await collect_material(
            self._session, self._settings, self._storage, canvas=canvas, owner=actor
        )
        return PublishPreview(canvas, material, await self._target(canvas, actor))

    async def preview_out(self, preview: PublishPreview, actor: User) -> TemplatePublishPreviewOut:
        material = preview.material
        inputs = [material.assets[asset_id] for asset_id in material.inputs]
        previews = await asyncio.gather(*[_asset_preview(self._storage, a) for a in inputs])
        uploads = [p for a, p in zip(inputs, previews, strict=True) if a.source == "upload"]
        works = [p for a, p in zip(inputs, previews, strict=True) if a.source != "upload"]
        target = preview.target
        return TemplatePublishPreviewOut(
            canvas_title=preview.canvas.title,
            node_count=count_flow_nodes(preview.canvas.snapshot),
            uploads=uploads,
            works=works,
            result_count=len(material.examples),
            skipped_results=[
                TemplateSkippedResultOut(node_id=s.node_id, name=s.name, reason=s.reason)
                for s in material.skipped
            ],
            target=(
                TemplatePublishTargetOut(
                    template_id=target.template.id,
                    title=target.template.title,
                    version=target.template.version,
                    status=target.status,
                )
                if target is not None
                else None
            ),
            assets_digest=material.digest,
            can_publish_system=actor.role == "system_admin",
        )

    async def _check_update(
        self,
        template: CanvasTemplate | None,
        canvas: Canvas,
        actor: User,
        version: int | None,
    ) -> CanvasTemplate:
        """更新原模版：须存在、未删、就是这张画布发布的（D40）、当前可维护，且版本与预览时一致。"""
        if (
            template is None
            or template.deleted_at is not None
            or template.source_canvas_id != canvas.id
        ):
            raise TemplateUnavailable(TEMPLATE_UNAVAILABLE)
        owner = await load_owner_facts(self._session, template.owner_user_id)
        if not can_maintain_template(
            actor, owner, viewer_pilot=True, is_example=template.builtin_key is not None
        ):
            raise TemplateUnavailable(TEMPLATE_UNAVAILABLE)
        if template.version != version:
            raise TemplateVersionConflict(PUBLISH_VERSION_CONFLICT)
        return template

    async def _reusable(self, template_id: uuid.UUID) -> dict[str, uuid.UUID]:
        """本模版已有的副本（作者素材 id → 示例文件 id），不论当前是否还被引用：
        (template_id, source_asset_id) 唯一，复用它而不是再插一行。"""
        rows = await self._session.execute(
            select(CanvasTemplateAsset.source_asset_id, CanvasTemplateAsset.id).where(
                CanvasTemplateAsset.template_id == template_id,
                CanvasTemplateAsset.source_asset_id.is_not(None),
            )
        )
        return {str(source): row_id for source, row_id in rows.all()}

    async def publish(
        self, canvas_id: uuid.UUID, actor: User, request: PublishRequest
    ) -> PublishOutcome:
        canvas = await self._canvases.owned(canvas_id, actor)
        title = clean_template_title(request.title)
        if request.as_system and (request.mode != "new" or actor.role != "system_admin"):
            raise SystemTemplateForbidden(SYSTEM_ONLY)
        nodes = canvas.snapshot.get("nodes") if isinstance(canvas.snapshot, dict) else None
        if not isinstance(nodes, dict) or not nodes:
            raise CanvasEmpty(CANVAS_EMPTY)
        material = await collect_material(
            self._session, self._settings, self._storage, canvas=canvas, owner=actor
        )
        if material.digest != request.assets_digest:
            raise PublishStale(PublishPreview(canvas, material, await self._target(canvas, actor)))
        target: CanvasTemplate | None = None
        if request.mode == "update":
            found = (
                await self._session.get(CanvasTemplate, request.template_id, populate_existing=True)
                if request.template_id is not None
                else None
            )
            target = await self._check_update(found, canvas, actor, request.template_version)
        template_id = target.id if target is not None else uuid.uuid4()
        reuse = await self._reusable(template_id) if target is not None else {}
        wanted = [material.assets[a] for a in material.inputs] + [
            material.assets[example.asset_id] for example in material.examples.values()
        ]
        mapping, rows, jobs = plan_copies(template_id, wanted, reuse)
        reused = {reuse[source.id] for source in wanted if source.id in reuse}
        # 复制最长 120 秒：先结束读事务、归还连接（此时没有未提交的写入，expire_on_commit=False）
        await self._session.commit()
        await copy_all(self._storage, jobs)
        try:
            return await self._commit(
                canvas=canvas,
                actor=actor,
                request=request,
                title=title,
                template_id=template_id,
                material=material,
                mapping=mapping,
                rows=rows,
                reused=reused,
            )
        except Exception as exc:
            # 写库失败或持锁复查不过：本次复制的文件限时删掉；rollback 自己抛错也照删，
            # 抛回原来的错误
            try:
                await self._session.rollback()
            except Exception as rollback_exc:
                log.warning("canvas template publish rollback failed: %r", rollback_exc)
            await discard_within_budget(self._storage, [job.target_key for job in jobs])
            if isinstance(exc, _ReusedCopyGoneError):
                # rollback 已释放模版锁并过期 ORM 对象；在锁外重读当前公开清单。
                await self._session.refresh(actor)
                raise PublishStale(await self.preview(canvas_id, actor)) from exc
            raise

    async def _commit(
        self,
        *,
        canvas: Canvas,
        actor: User,
        request: PublishRequest,
        title: str,
        template_id: uuid.UUID,
        material: PublishMaterial,
        mapping: dict[str, str],
        rows: list[NewTemplateAsset],
        reused: set[uuid.UUID],
    ) -> PublishOutcome:
        snapshot = rewrite_assets(canvas.snapshot, mapping)
        examples = {
            node_id: {
                "asset_id": mapping[example.asset_id],
                "media": example.media,
                "generated_at": example.generated_at.isoformat(),
            }
            for node_id, example in material.examples.items()
        }
        cover_id, cover_media = pick_cover(snapshot, examples)
        node_count = count_flow_nodes(snapshot)
        now = _utcnow()
        after = {"title": title, "node_count": node_count}
        if request.mode == "update":
            locked = await self._session.scalar(
                select(CanvasTemplate)
                .where(CanvasTemplate.id == template_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            template = await self._check_update(locked, canvas, actor, request.template_version)
            if reused:
                alive = await self._session.scalar(
                    select(func.count())
                    .select_from(CanvasTemplateAsset)
                    .where(CanvasTemplateAsset.id == any_(uuid_array(reused)))
                )
                if alive != len(reused):
                    raise _ReusedCopyGoneError
            before = {
                "title": template.title,
                "version": template.version,
                "node_count": template.node_count,
            }
            template.title = title
            template.snapshot = snapshot
            template.schema_version = canvas.schema_version
            template.examples = examples
            template.cover_asset_id = uuid.UUID(cover_id) if cover_id else None
            template.cover_media = cover_media
            template.node_count = node_count
            template.version += 1
            template.last_edited_by = actor.id
            template.last_published_at = now
            template.updated_at = now
            action = "canvas_template.update"
            audit_before: dict[str, Any] | None = before
            audit_after: dict[str, Any] = {**after, "version": template.version}
            created = False
        else:
            template = CanvasTemplate(
                id=template_id,
                owner_user_id=None if request.as_system else actor.id,
                created_by=actor.id,
                last_edited_by=actor.id,
                title=title,
                snapshot=snapshot,
                schema_version=canvas.schema_version,
                examples=examples,
                cover_asset_id=uuid.UUID(cover_id) if cover_id else None,
                cover_media=cover_media,
                node_count=node_count,
                version=1,
                source_canvas_id=canvas.id,
                last_published_at=now,
                created_at=now,
                updated_at=now,
            )
            self._session.add(template)
            await self._session.flush()
            action = "canvas_template.publish"
            audit_before = None
            audit_after = {
                "title": title,
                "version": 1,
                "node_count": node_count,
                "is_system": request.as_system,
                "source_canvas_id": str(canvas.id),
            }
            created = True
        for row in rows:
            source = row.source
            self._session.add(
                CanvasTemplateAsset(
                    id=row.id,
                    template_id=template.id,
                    media=source.media,
                    mime_type=source.mime_type,
                    size_bytes=source.size_bytes,
                    width=source.width,
                    height=source.height,
                    duration_seconds=source.duration_seconds,
                    storage_key=row.storage_key,
                    thumbnail_storage_key=row.thumbnail_storage_key,
                    card_preview_storage_key=row.card_preview_storage_key,
                    name=source.name,
                    text_excerpt=source.text_excerpt,
                    source_asset_id=uuid.UUID(source.id),
                )
            )
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action=action,
            target_type="canvas_template",
            target_id=str(template.id),
            before=audit_before,
            after=audit_after,
        )
        await self._session.commit()
        return PublishOutcome(
            template_id=template.id, version=template.version, title=template.title, created=created
        )
