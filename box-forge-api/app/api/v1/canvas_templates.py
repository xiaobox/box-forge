"""画布模版（第 4 批 spec §5–§8、计划 C33–C36）：发布、模版库、预览、新建与应用、维护。

只收网页会话（CLI 令牌 403），总开关关时 404；路径写全（发布与应用挂在 /canvases 下）。
读与维护接口 4b 起用 require_canvas_reader（管理员不过试点准入，spec E1）；
新建、应用、发布始终试点准入。
"""

from __future__ import annotations

import logging
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.canvases import CANVAS_NOT_FOUND, canvas_list_item
from app.canvas.access import CanvasReader, require_canvas_reader, require_canvas_user
from app.canvas.runs import CANVAS_BUSY, CanvasBusy
from app.canvas.service import (
    CanvasInvalid,
    CanvasNotFound,
    decode_offset_cursor,
    encode_offset_cursor,
)
from app.canvas.template_copy import enqueue_template_cleanup
from app.canvas.template_errors import (
    PUBLISH_STALE,
    CanvasEmpty,
    CanvasNotEmpty,
    PublishStale,
    SystemTemplateForbidden,
    TemplateBroken,
    TemplateChanged,
    TemplateCopyFailed,
    TemplateInvalid,
    TemplateNotFound,
    TemplateReadonly,
    TemplateTitleInvalid,
    TemplateTooLarge,
    TemplateUnavailable,
    TemplateVersionConflict,
)
from app.canvas.template_publish_service import PublishRequest, TemplatePublishService
from app.canvas.template_service import CanvasTemplateService
from app.deps import get_db_session, get_object_storage, get_settings_dep
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.asset import AssetImageMetadataOut, AssetTextOut
from app.schemas.canvas import CanvasAssetPreviewsOut, CanvasListItemOut
from app.schemas.canvas_templates import (
    CanvasTemplateApplyIn,
    CanvasTemplateApplyOut,
    CanvasTemplateAssetPreviewsIn,
    CanvasTemplateDetailOut,
    CanvasTemplateInstantiateIn,
    CanvasTemplateListOut,
    CanvasTemplateMetaOut,
    CanvasTemplateRenameIn,
    CanvasTemplateSaveIn,
    TemplatePublishIn,
    TemplatePublishOut,
    TemplatePublishPreviewOut,
)
from app.services.reference_image_metadata import ImageMetadataError, template_image_preview
from app.settings import Settings

log = logging.getLogger(__name__)

router = APIRouter(tags=["canvas-templates"])


def conflict(code: str, message: str, **extra: object) -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, detail={"code": code, "message": message, **extra}
    )


def _publish_service(
    request: Request, session: AsyncSession, settings: Settings, storage: ObjectStorage
) -> TemplatePublishService:
    return TemplatePublishService(session, settings, storage, request.app.state.event_bus)


@router.post(
    "/canvases/{canvas_id}/template-publish/preview", response_model=TemplatePublishPreviewOut
)
async def preview_publish(
    canvas_id: uuid.UUID,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> TemplatePublishPreviewOut:
    service = _publish_service(request, session, settings, storage)
    try:
        preview = await service.preview(canvas_id, user)
    except CanvasNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND) from exc
    return await service.preview_out(preview, user)


@router.post("/canvases/{canvas_id}/template-publish", response_model=TemplatePublishOut)
async def publish_template(
    canvas_id: uuid.UUID,
    payload: TemplatePublishIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> TemplatePublishOut:
    service = _publish_service(request, session, settings, storage)
    try:
        outcome = await service.publish(
            canvas_id,
            user,
            PublishRequest(
                mode=payload.mode,
                title=payload.title,
                template_id=payload.template_id,
                template_version=payload.template_version,
                assets_digest=payload.assets_digest,
                as_system=payload.as_system,
            ),
        )
    except CanvasNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND) from exc
    except (TemplateTitleInvalid, CanvasEmpty) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    except SystemTemplateForbidden as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except TemplateUnavailable as exc:
        raise conflict("template_unavailable", str(exc)) from exc
    except TemplateVersionConflict as exc:
        raise conflict("template_version_conflict", str(exc)) from exc
    except PublishStale as exc:
        preview = await service.preview_out(exc.preview, user)
        raise conflict(
            "publish_stale", PUBLISH_STALE, preview=preview.model_dump(mode="json")
        ) from exc
    except TemplateCopyFailed as exc:
        # D35：对象存储复制失败是基础设施故障，503 照常触发飞书 P1 告警
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    if not outcome.created:
        await enqueue_template_cleanup(request.app.state.arq_pool, outcome.template_id)
    return TemplatePublishOut(
        template_id=outcome.template_id,
        version=outcome.version,
        title=outcome.title,
        created=outcome.created,
    )


def _template_service(
    request: Request, session: AsyncSession, settings: Settings, storage: ObjectStorage
) -> CanvasTemplateService:
    return CanvasTemplateService(session, settings, storage, request.app.state.event_bus)


def _gone(exc: Exception) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc))


def _readonly(exc: TemplateReadonly) -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, detail={"code": "template_readonly", "message": str(exc)}
    )


@router.get("/canvas-templates", response_model=CanvasTemplateListOut)
async def list_templates(
    request: Request,
    scope: Literal["all", "mine"] = Query("all"),
    q: str | None = Query(None),
    cursor: str | None = Query(None, max_length=64),
    limit: int = Query(24, ge=1, le=60),
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasTemplateListOut:
    try:
        offset = decode_offset_cursor(cursor) if cursor else 0
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="分页参数无效") from exc
    service = _template_service(request, session, settings, storage)
    rows, next_offset = await service.list_templates(
        reader.user, scope=scope, q=q, offset=offset, limit=limit
    )
    return CanvasTemplateListOut(
        items=[await service.item_out(row, reader.user, viewer_pilot=reader.pilot) for row in rows],
        next_cursor=encode_offset_cursor(next_offset) if next_offset is not None else None,
    )


@router.get("/canvas-templates/{template_id}", response_model=CanvasTemplateDetailOut)
async def get_template(
    template_id: uuid.UUID,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasTemplateDetailOut:
    try:
        return await _template_service(request, session, settings, storage).detail(
            template_id, reader.user, viewer_pilot=reader.pilot
        )
    except TemplateNotFound as exc:
        raise _gone(exc) from exc


@router.post(
    "/canvas-templates/{template_id}/asset-previews", response_model=CanvasAssetPreviewsOut
)
async def template_asset_previews(
    template_id: uuid.UUID,
    payload: CanvasTemplateAssetPreviewsIn,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasAssetPreviewsOut:
    service = _template_service(request, session, settings, storage)
    try:
        template = await service.get_live(template_id)
    except TemplateNotFound as exc:
        raise _gone(exc) from exc
    return CanvasAssetPreviewsOut(items=await service.asset_previews(template, payload.asset_ids))


@router.post(
    "/canvas-templates/{template_id}/assets/{asset_id}/image-preview",
    response_model=AssetImageMetadataOut,
)
async def template_asset_image_preview(
    template_id: uuid.UUID,
    asset_id: uuid.UUID,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> AssetImageMetadataOut:
    try:
        return await template_image_preview(session, template_id, asset_id, storage)
    except ImageMetadataError as exc:
        raise HTTPException(exc.status_code, detail=str(exc)) from exc


@router.get("/canvas-templates/{template_id}/assets/{asset_id}/text", response_model=AssetTextOut)
async def template_asset_text(
    template_id: uuid.UUID,
    asset_id: uuid.UUID,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> AssetTextOut:
    service = _template_service(request, session, settings, storage)
    try:
        template = await service.get_live(template_id)
        return await service.asset_text(template, asset_id)
    except TemplateNotFound as exc:
        raise _gone(exc) from exc


async def _changed(
    service: CanvasTemplateService, exc: TemplateChanged, user: User
) -> HTTPException:
    """预览之后模版被更新：带上最新详情，前端刷新预览、请用户再看一眼（spec §7.1）。"""
    try:
        detail = await service.detail(exc.template_id, user, viewer_pilot=True)
    except TemplateNotFound as gone:
        # 比完版本、取最新详情之前模版被删：按「模版已删」处理（C35 共同错误 404）
        return _gone(gone)
    return conflict("template_changed", str(exc), template=detail.model_dump(mode="json"))


def _broken(template_id: uuid.UUID, exc: TemplateBroken) -> HTTPException:
    log.warning("canvas template broken template=%s rejected=%s", template_id, exc.rejected)
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc))


@router.post(
    "/canvas-templates/{template_id}/instantiate",
    response_model=CanvasListItemOut,
    status_code=status.HTTP_201_CREATED,
)
async def instantiate_template(
    template_id: uuid.UUID,
    payload: CanvasTemplateInstantiateIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasListItemOut:
    service = _template_service(request, session, settings, storage)
    try:
        canvas = await service.instantiate(
            template_id,
            user,
            version=payload.version,
            title=payload.title,
            project_id=payload.project_id,
        )
    except TemplateNotFound as exc:
        raise _gone(exc) from exc
    except TemplateChanged as exc:
        raise await _changed(service, exc, user) from exc
    except TemplateCopyFailed as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except TemplateBroken as exc:
        raise _broken(template_id, exc) from exc
    except (TemplateTooLarge, CanvasInvalid) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return canvas_list_item(await service.canvas_row(canvas))


@router.post("/canvases/{canvas_id}/apply-template", response_model=CanvasTemplateApplyOut)
async def apply_template(
    canvas_id: uuid.UUID,
    payload: CanvasTemplateApplyIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasTemplateApplyOut:
    service = _template_service(request, session, settings, storage)
    try:
        outcome = await service.apply(
            canvas_id, user, template_id=payload.template_id, version=payload.version
        )
    except CanvasNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND) from exc
    except TemplateNotFound as exc:
        raise _gone(exc) from exc
    except TemplateChanged as exc:
        raise await _changed(service, exc, user) from exc
    except TemplateCopyFailed as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except TemplateBroken as exc:
        raise _broken(payload.template_id, exc) from exc
    except TemplateTooLarge as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    except CanvasNotEmpty as exc:
        raise conflict("canvas_not_empty", str(exc)) from exc
    except CanvasBusy as exc:
        raise conflict("canvas_busy", CANVAS_BUSY) from exc
    return CanvasTemplateApplyOut(
        seq=outcome.seq,
        client_op_id=outcome.client_op_id,
        ops=outcome.ops,
        source_template_id=outcome.template_id,
    )


@router.patch("/canvas-templates/{template_id}", response_model=CanvasTemplateMetaOut)
async def rename_template(
    template_id: uuid.UUID,
    payload: CanvasTemplateRenameIn,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasTemplateMetaOut:
    service = _template_service(request, session, settings, storage)
    try:
        template = await service.rename(
            template_id,
            reader.user,
            title=payload.title,
            version=payload.version,
            actor_pilot=reader.pilot,
        )
    except TemplateTitleInvalid as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    except TemplateReadonly as exc:
        raise _readonly(exc) from exc
    except TemplateNotFound as exc:
        raise _gone(exc) from exc
    except TemplateVersionConflict as exc:
        raise conflict("template_version_conflict", str(exc)) from exc
    return CanvasTemplateMetaOut(
        id=template.id,
        title=template.title,
        version=template.version,
        updated_at=template.updated_at,
    )


@router.delete("/canvas-templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(
    template_id: uuid.UUID,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> Response:
    try:
        await _template_service(request, session, settings, storage).delete(
            template_id, reader.user, actor_pilot=reader.pilot
        )
    except TemplateReadonly as exc:
        raise _readonly(exc) from exc
    except TemplateNotFound as exc:
        raise _gone(exc) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/canvas-templates/{template_id}", response_model=CanvasTemplateDetailOut)
async def save_template(
    template_id: uuid.UUID,
    payload: CanvasTemplateSaveIn,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasTemplateDetailOut:
    """模版编辑器保存（spec §9）：维护权按 can_maintain_template；
    版本不一致 409，写入规则不过 422。"""
    service = _template_service(request, session, settings, storage)
    try:
        template = await service.save(
            template_id,
            reader.user,
            version=payload.version,
            title=payload.title,
            snapshot=payload.snapshot,
            removed_examples=payload.removed_examples,
            actor_pilot=reader.pilot,
        )
    except TemplateTitleInvalid as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    except TemplateReadonly as exc:
        raise _readonly(exc) from exc
    except TemplateNotFound as exc:
        raise _gone(exc) from exc
    except TemplateVersionConflict as exc:
        raise conflict("template_version_conflict", str(exc)) from exc
    except TemplateInvalid as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "template_invalid",
                "message": str(exc),
                "rejected": [{"index": index, "reason": reason} for index, reason in exc.rejected],
            },
        ) from exc
    # 编辑后不再被引用的示例文件（移除的示例素材 / 结果）：提交后入队清理（D37）
    await enqueue_template_cleanup(request.app.state.arq_pool, template.id)
    try:
        return await service.detail(template.id, reader.user, viewer_pilot=reader.pilot)
    except TemplateNotFound as exc:  # 已保存，取详情前被别人删掉
        raise _gone(exc) from exc
