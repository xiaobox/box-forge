"""画布模型目录（spec §5.3）与节点运行位置（D8）。只收网页会话并经画布准入。"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.access import CanvasReader, require_canvas_reader, require_canvas_user
from app.canvas.model_catalog import build_catalog
from app.deps import get_db_session, get_settings_dep
from app.models import Canvas, CanvasNodeRun, User
from app.schemas.canvas_runs import CanvasModelCatalogOut, CanvasNodeRunLocationOut
from app.services.model_visibility import build_enabled_models, visible_models
from app.settings import Settings

router = APIRouter(prefix="/canvas", tags=["canvas"])

NODE_RUN_NOT_FOUND = "这个任务所在的画布已删除，或你没有权限查看"


@router.get("/models", response_model=CanvasModelCatalogOut)
async def canvas_models(
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasModelCatalogOut:
    """按查看者的模型权限列目录；不在试点的管理员也能读（模版编辑器里要选模型，spec §10.4）。"""
    visible = await visible_models(session, settings, reader.user)
    return build_catalog(build_enabled_models(settings), {str(m["model_id"]) for m in visible})


@router.get("/node-runs/{node_run_id}", response_model=CanvasNodeRunLocationOut)
async def node_run_location(
    node_run_id: uuid.UUID,
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
) -> CanvasNodeRunLocationOut:
    row = (
        await session.execute(
            select(CanvasNodeRun.canvas_id, CanvasNodeRun.node_id)
            .join(Canvas, Canvas.id == CanvasNodeRun.canvas_id)
            .where(
                CanvasNodeRun.id == node_run_id,
                Canvas.owner_user_id == user.id,
                Canvas.deleted_at.is_(None),
            )
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NODE_RUN_NOT_FOUND)
    return CanvasNodeRunLocationOut(canvas_id=row.canvas_id, node_id=row.node_id)
