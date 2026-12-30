"""用户作品页「画布」页签（第 4 批 spec §10.4，计划 C43）：管理员按范围看某个成员的画布列表。

准入 require_canvas_admin（不看试点，用户 2026-10-04 答复 1）；范围按 can_view_readonly（归属人当前
一级团队由自己管辖、且在职；系统管理员全部），越权与不存在都 404。不写审计（打开画布时才记）。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.canvases import canvas_list_item
from app.canvas.access import CanvasReader, require_canvas_admin
from app.canvas.eligibility import can_view_readonly
from app.canvas.service import CanvasService, decode_offset_cursor, encode_offset_cursor
from app.deps import get_db_session, get_settings_dep
from app.models import User
from app.schemas.canvas import CanvasListOut
from app.settings import Settings

router = APIRouter(prefix="/users", tags=["admin-canvases"])

MEMBER_NOT_FOUND = "找不到这位成员"


@router.get("/{user_id}/canvases", response_model=CanvasListOut)
async def list_user_canvases(
    user_id: uuid.UUID,
    request: Request,
    q: str | None = Query(None),
    cursor: str | None = Query(None, max_length=64),
    limit: int = Query(24, ge=1, le=60),
    reader: CanvasReader = Depends(require_canvas_admin),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasListOut:
    target = await session.get(User, user_id)
    if target is None or not can_view_readonly(reader.user, target):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=MEMBER_NOT_FOUND)
    try:
        offset = decode_offset_cursor(cursor) if cursor else 0
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="分页参数无效") from exc
    rows, next_offset = await CanvasService(
        session, request.app.state.event_bus, settings
    ).list_canvases(target, q=q, offset=offset, limit=limit, include_thumbnail_source=True)
    return CanvasListOut(
        items=[canvas_list_item(r, with_thumbnail=True) for r in rows],
        next_cursor=encode_offset_cursor(next_offset) if next_offset is not None else None,
    )
