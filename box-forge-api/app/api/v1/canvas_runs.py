"""画布运行（spec §5.4）：预检、创建运行与停止、状态投影（Task 12）。"""

from __future__ import annotations

import uuid
from typing import cast

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.canvases import CANVAS_NOT_FOUND, canvas_view_error
from app.canvas.access import CanvasReader, require_canvas_reader, require_canvas_user
from app.canvas.preflight import (
    PreflightAllResult,
    PreflightResult,
    preflight_all,
    preflight_node,
)
from app.canvas.problems import Problem
from app.canvas.runs import (
    CANVAS_BUSY,
    CANVAS_CHANGED,
    CANVAS_CHANGED_CODE,
    NOT_READY,
    PREVIEW_STALE,
    PREVIEW_STALE_CODE,
    RUN_NOT_FOUND,
    CanvasBusy,
    CanvasChanged,
    PreviewStale,
    RunNotFound,
    RunProblems,
    RunService,
    enqueue_advance,
)
from app.canvas.service import CanvasNotFound, CanvasPilotRequired, CanvasService
from app.canvas.state import canvas_state
from app.deps import get_db_session, get_object_storage, get_settings_dep
from app.infra.db import restart_as_repeatable_read
from app.infra.object_storage import ObjectStorage
from app.models import Canvas, User
from app.schemas.canvas_runs import (
    CanvasProblemOut,
    CanvasRunCountsOut,
    CanvasRunCreateIn,
    CanvasRunDecisionOut,
    CanvasRunOut,
    CanvasRunPreviewIn,
    CanvasRunPreviewOut,
    CanvasStateOut,
)
from app.settings import Settings

router = APIRouter(prefix="/canvases", tags=["canvases"])


def problem_out(p: Problem) -> CanvasProblemOut:
    return CanvasProblemOut(
        node_id=p.node_id,
        field=p.field,
        code=p.code,
        message=p.message,
        detail=p.detail,
        subject=p.subject,
    )


def preview_out(result: PreflightResult | PreflightAllResult) -> CanvasRunPreviewOut:
    return CanvasRunPreviewOut(
        ok=not result.problems,
        problems=[problem_out(p) for p in result.problems],
        counts=CanvasRunCountsOut(**result.counts),
        reuse=result.reuse,
        preview_digest=result.digest if isinstance(result, PreflightAllResult) else None,
        decisions=[
            CanvasRunDecisionOut(
                node_id=d.node_id,
                name=d.name,
                action=d.action,
                category=d.category,
                reason=d.reason,
            )
            for d in result.decisions
        ]
        if isinstance(result, PreflightAllResult)
        else [],
    )


async def owned_canvas(
    request: Request, session: AsyncSession, settings: Settings, canvas_id: uuid.UUID, user: User
) -> Canvas:
    """只有归属人能运行、预检、停止（只读查看的管理员也 404，与写入同口径）。"""
    try:
        return await CanvasService(session, request.app.state.event_bus, settings).owned(
            canvas_id, user
        )
    except CanvasNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND) from exc


@router.post("/{canvas_id}/runs/preview", response_model=CanvasRunPreviewOut)
async def preview_run(
    canvas_id: uuid.UUID,
    payload: CanvasRunPreviewIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasRunPreviewOut:
    canvas = await owned_canvas(request, session, settings, canvas_id, user)
    registry = request.app.state.provider_registry
    result: PreflightResult | PreflightAllResult
    if payload.scope == "all":
        result = await preflight_all(
            session, settings, registry, storage, canvas=canvas, owner=user
        )
    else:
        result = await preflight_node(
            session,
            settings,
            registry,
            storage,
            canvas=canvas,
            owner=user,
            node_id=cast(str, payload.node_id),
            force=payload.force,
        )
    return preview_out(result)


def _run_service(
    request: Request, session: AsyncSession, settings: Settings, storage: ObjectStorage
) -> RunService:
    return RunService(
        session, settings, request.app.state.provider_registry, storage, request.app.state.event_bus
    )


@router.post("/{canvas_id}/runs", response_model=CanvasRunOut, status_code=status.HTTP_201_CREATED)
async def create_run(
    canvas_id: uuid.UUID,
    payload: CanvasRunCreateIn,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasRunOut:
    service = _run_service(request, session, settings, storage)
    try:
        if payload.scope == "all":
            run = await service.create_all_run(
                canvas_id, user, preview_digest=cast(str, payload.preview_digest)
            )
        else:
            run = await service.create_node_run(
                canvas_id, user, node_id=cast(str, payload.node_id), force=payload.force
            )
    except CanvasNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND) from exc
    except CanvasBusy as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=CANVAS_BUSY) from exc
    except CanvasChanged as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={"code": CANVAS_CHANGED_CODE, "message": CANVAS_CHANGED},
        ) from exc
    except PreviewStale as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={
                "code": PREVIEW_STALE_CODE,
                "message": PREVIEW_STALE,
                "preview": preview_out(exc.result).model_dump(mode="json"),
            },
        ) from exc
    except RunProblems as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "message": NOT_READY,
                "problems": [problem_out(p).model_dump() for p in exc.problems],
            },
        ) from exc
    await enqueue_advance(request.app.state.arq_pool, run.id)
    return CanvasRunOut.model_validate(run)


@router.post("/{canvas_id}/runs/{run_id}/stop", response_model=CanvasRunOut)
async def stop_run(
    canvas_id: uuid.UUID,
    run_id: uuid.UUID,
    request: Request,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasRunOut:
    service = _run_service(request, session, settings, storage)
    try:
        run = await service.stop_run(canvas_id, user, run_id)
    except CanvasNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=CANVAS_NOT_FOUND) from exc
    except RunNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=RUN_NOT_FOUND) from exc
    await enqueue_advance(request.app.state.arq_pool, run.id)
    return CanvasRunOut.model_validate(run)


@router.get("/{canvas_id}/state", response_model=CanvasStateOut)
async def get_state(
    canvas_id: uuid.UUID,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasStateOut:
    """归属人与可只读查看的管理员可读；不写审计（打开画布时 GET /canvases/{id} 已经记过）。"""
    await restart_as_repeatable_read(session)
    try:
        view = await CanvasService(session, request.app.state.event_bus, settings).view_canvas(
            canvas_id, reader.user, audit=False, viewer_pilot=reader.pilot
        )
    except (CanvasNotFound, CanvasPilotRequired) as exc:
        raise canvas_view_error(exc) from exc
    return await canvas_state(session, settings, canvas=view.canvas, owner=view.owner)
