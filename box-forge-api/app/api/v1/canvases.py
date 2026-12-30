"""画布：列表、新建、查看（含只读）、改名 / 置顶 / 改项目、删除、写入、复制（spec §5.1）。"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.access import CanvasReader, require_canvas_reader, require_canvas_user
from app.canvas.doc import thumbnail_of
from app.canvas.eligibility import CANVAS_NOT_ENABLED
from app.canvas.runs import enqueue_advance
from app.canvas.service import (
    CanvasInvalid,
    CanvasListRow,
    CanvasNotFound,
    CanvasPilotRequired,
    CanvasService,
    decode_offset_cursor,
    encode_offset_cursor,
)
from app.deps import get_db_session, get_settings_dep
from app.models import Canvas, User
from app.schemas.canvas import (
    CanvasCreateIn,
    CanvasListItemOut,
    CanvasListOut,
    CanvasOpsIn,
    CanvasOpsOut,
    CanvasOut,
    CanvasOwnerOut,
    CanvasPatchIn,
    CanvasRejectionOut,
    CanvasThumbnailOut,
)
from app.services.display_names import resolve_display_name
from app.settings import Settings

router = APIRouter(prefix="/canvases", tags=["canvases"])

CANVAS_NOT_FOUND = "找不到这张画布，可能已经删除了"


def _service(request: Request, session: AsyncSession, settings: Settings) -> CanvasService:
    return CanvasService(session, request.app.state.event_bus, settings)


def _icon_url(project_id: uuid.UUID | None, icon_key: str | None) -> str | None:
    return f"/api/v1/projects/{project_id}/icon" if project_id and icon_key else None


def canvas_list_item(row: CanvasListRow, *, with_thumbnail: bool = False) -> CanvasListItemOut:
    return CanvasListItemOut(
        id=row.id,
        title=row.title,
        pinned=row.pinned_at is not None,
        project_id=row.project_id,
        project_name=row.project_name,
        project_color=row.project_color,
        project_icon_url=_icon_url(row.project_id, row.project_icon_storage_key),
        created_at=row.created_at,
        updated_at=row.updated_at,
        thumbnail=(
            CanvasThumbnailOut.model_validate(thumbnail_of(row.thumbnail_source))
            if with_thumbnail and row.thumbnail_source is not None
            else None
        ),
    )


def _canvas_out(
    row: CanvasListRow, canvas: Canvas, owner: User, *, readonly: bool, settings: Settings
) -> CanvasOut:
    return CanvasOut(
        **canvas_list_item(row).model_dump(),
        seq=canvas.seq,
        schema_version=canvas.schema_version,
        snapshot=canvas.snapshot,
        owner=CanvasOwnerOut(id=owner.id, name=resolve_display_name(owner.name, owner.en_name)),
        readonly=readonly,
        max_nodes=settings.canvas_max_nodes,
    )


def _not_found(exc: Exception) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND)


def canvas_view_error(exc: Exception) -> HTTPException:
    """画布读接口的对象判断（计划 C39）：找不到 / 越权 404；归属人自己没过试点准入 403。"""
    if isinstance(exc, CanvasPilotRequired):
        return HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_NOT_ENABLED)
    return HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND)


@router.get("", response_model=CanvasListOut)
async def list_canvases(
    request: Request,
    q: str | None = Query(None),
    cursor: str | None = Query(None, max_length=64),
    limit: int = Query(30, ge=1, le=60),
    include_thumbnail: bool = Query(False),
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasListOut:
    try:
        offset = decode_offset_cursor(cursor) if cursor else 0
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="分页参数无效") from exc
    rows, next_offset = await _service(request, session, settings).list_canvases(
        user, q=q, offset=offset, limit=limit, include_thumbnail_source=include_thumbnail
    )
    return CanvasListOut(
        items=[canvas_list_item(r, with_thumbnail=include_thumbnail) for r in rows],
        next_cursor=encode_offset_cursor(next_offset) if next_offset is not None else None,
    )


@router.post("", response_model=CanvasOut, status_code=status.HTTP_201_CREATED)
async def create_canvas(
    payload: CanvasCreateIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasOut:
    service = _service(request, session, settings)
    try:
        canvas = await service.create_canvas(
            user, title=payload.title, project_id=payload.project_id
        )
    except CanvasInvalid as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return _canvas_out(
        await service.row_of(canvas), canvas, user, readonly=False, settings=settings
    )


@router.get("/{canvas_id}", response_model=CanvasOut)
async def get_canvas(
    canvas_id: uuid.UUID,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasOut:
    service = _service(request, session, settings)
    try:
        view = await service.view_canvas(
            canvas_id, reader.user, audit=True, viewer_pilot=reader.pilot
        )
    except (CanvasNotFound, CanvasPilotRequired) as exc:
        raise canvas_view_error(exc) from exc
    row = await service.row_of(view.canvas)
    return _canvas_out(row, view.canvas, view.owner, readonly=view.readonly, settings=settings)


@router.patch("/{canvas_id}", response_model=CanvasListItemOut)
async def patch_canvas(
    canvas_id: uuid.UUID,
    payload: CanvasPatchIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasListItemOut:
    service = _service(request, session, settings)
    try:
        canvas = await service.update_meta(canvas_id, user, payload.model_dump(exclude_none=True))
    except CanvasNotFound as exc:
        raise _not_found(exc) from exc
    except CanvasInvalid as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return canvas_list_item(await service.row_of(canvas))


@router.delete("/{canvas_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_canvas(
    canvas_id: uuid.UUID,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    try:
        stopped = await _service(request, session, settings).delete_canvas(canvas_id, user)
    except CanvasNotFound as exc:
        raise _not_found(exc) from exc
    # 被改成停止中的运行马上推进一次：排队节点立刻停，不等兜底扫描（与停止接口一致）
    for run_id in stopped:
        await enqueue_advance(request.app.state.arq_pool, run_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{canvas_id}/ops", response_model=CanvasOpsOut)
async def apply_canvas_ops(
    canvas_id: uuid.UUID,
    payload: CanvasOpsIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasOpsOut:
    try:
        outcome = await _service(request, session, settings).apply(
            canvas_id,
            ops=[op.model_dump(exclude_unset=True) for op in payload.ops],
            client_op_id=payload.client_op_id,
            actor=user,
        )
    except CanvasNotFound as exc:
        raise _not_found(exc) from exc
    except CanvasInvalid as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return CanvasOpsOut(
        seq=outcome.seq,
        applied=outcome.applied,
        rejected=[CanvasRejectionOut(**r) for r in outcome.rejected],
        duplicate=outcome.duplicate,
    )


@router.post(
    "/{canvas_id}/duplicate", response_model=CanvasListItemOut, status_code=status.HTTP_201_CREATED
)
async def duplicate_canvas(
    canvas_id: uuid.UUID,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasListItemOut:
    service = _service(request, session, settings)
    try:
        clone = await service.duplicate_canvas(canvas_id, user)
    except CanvasNotFound as exc:
        raise _not_found(exc) from exc
    return canvas_list_item(await service.row_of(clone))
