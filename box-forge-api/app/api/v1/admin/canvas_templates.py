"""管理中心「画布模版」（第 4 批 spec §10.2，计划 C42）：列表、名称 / 归属人搜索、
「全部 / 我可管理的」。

准入 require_canvas_admin：总开关关 404、只收网页会话、团队管理员 / 系统管理员（不看试点，E1）。
预览、编辑、重命名、删除复用 /canvas-templates 下的接口（权限都走 can_maintain_template）。
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.access import CanvasReader, require_canvas_admin
from app.canvas.service import decode_offset_cursor, encode_offset_cursor
from app.canvas.template_service import CanvasTemplateService
from app.deps import get_db_session, get_object_storage, get_settings_dep
from app.infra.object_storage import ObjectStorage
from app.schemas.canvas_templates import AdminCanvasTemplateListOut
from app.settings import Settings

router = APIRouter(prefix="/canvas-templates", tags=["admin-canvas-templates"])


@router.get("", response_model=AdminCanvasTemplateListOut)
async def list_admin_templates(
    request: Request,
    q: str | None = Query(None),
    owner_q: str | None = Query(None),
    scope: Literal["all", "manageable"] = Query("all"),
    cursor: str | None = Query(None, max_length=64),
    limit: int = Query(30, ge=1, le=60),
    reader: CanvasReader = Depends(require_canvas_admin),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> AdminCanvasTemplateListOut:
    try:
        offset = decode_offset_cursor(cursor) if cursor else 0
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="分页参数无效") from exc
    service = CanvasTemplateService(session, settings, storage, request.app.state.event_bus)
    rows, next_offset = await service.admin_list(
        reader.user,
        q=q,
        owner_q=owner_q,
        scope=scope,
        offset=offset,
        limit=limit,
        viewer_pilot=reader.pilot,
    )
    return AdminCanvasTemplateListOut(
        items=[service.admin_item_out(r, reader.user, viewer_pilot=reader.pilot) for r in rows],
        next_cursor=encode_offset_cursor(next_offset) if next_offset is not None else None,
    )
