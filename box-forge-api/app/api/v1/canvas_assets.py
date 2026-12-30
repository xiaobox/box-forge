"""画布里的素材接口（spec §6.2）：资源库候选、节点素材预览。只收网页会话并经画布准入。"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.canvases import canvas_view_error
from app.canvas.access import CanvasReader, require_canvas_reader, require_canvas_user
from app.canvas.assets import asset_previews, list_library
from app.canvas.context import generate_node_ids
from app.canvas.results import latest_results
from app.canvas.rules import asset_ids_in_snapshot
from app.canvas.service import CanvasNotFound, CanvasPilotRequired, CanvasService
from app.deps import get_db_session, get_object_storage, get_settings_dep
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.canvas import (
    CanvasAssetPreviewsIn,
    CanvasAssetPreviewsOut,
    CanvasLibraryPageOut,
    LibraryTab,
)
from app.services.asset_service import decode_reference_cursor, encode_reference_cursor
from app.settings import Settings

router = APIRouter(prefix="/canvas", tags=["canvas"])


@router.get("/library", response_model=CanvasLibraryPageOut)
async def list_canvas_library(
    tab: LibraryTab = Query(...),
    cursor: str | None = Query(None, max_length=160),
    limit: int = Query(24, ge=1, le=60),
    user: User = Depends(require_canvas_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> CanvasLibraryPageOut:
    try:
        parsed = decode_reference_cursor(cursor) if cursor else None
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="分页参数无效") from exc
    items, next_cursor = await list_library(
        session, storage, owner_id=user.id, tab=tab, cursor=parsed, limit=limit
    )
    return CanvasLibraryPageOut(
        items=items,
        next_cursor=encode_reference_cursor(next_cursor) if next_cursor is not None else None,
    )


@router.post("/asset-previews", response_model=CanvasAssetPreviewsOut)
async def canvas_asset_previews(
    payload: CanvasAssetPreviewsIn,
    request: Request,
    reader: CanvasReader = Depends(require_canvas_reader),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasAssetPreviewsOut:
    service = CanvasService(session, request.app.state.event_bus, settings)
    try:
        # 能看这张画布才行；不写审计（打开画布时 GET /canvases/{id} 已经记过一次）
        view = await service.view_canvas(
            payload.canvas_id, reader.user, audit=False, viewer_pilot=reader.pilot
        )
    except (CanvasNotFound, CanvasPilotRequired) as exc:
        raise canvas_view_error(exc) from exc
    only: set[uuid.UUID] | None = None
    if view.readonly:
        # 只读查看者只能看这张画布里用到的素材与运行产出：归属人的其他作品不借这个接口给出去
        snapshot = view.canvas.snapshot
        results = await latest_results(session, view.canvas.id, generate_node_ids(snapshot))
        outputs = {a for r in results.values() for a in r.outputs}
        only = {uuid.UUID(i) for i in asset_ids_in_snapshot(snapshot) | outputs}
    items = await asset_previews(
        session, storage, owner_id=view.owner.id, asset_ids=payload.asset_ids, only=only
    )
    return CanvasAssetPreviewsOut(items=items)
