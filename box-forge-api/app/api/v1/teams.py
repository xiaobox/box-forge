"""Public team dictionary — read-only brief list for filter dropdowns (F10)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, require_scope
from app.schemas.team import TeamBriefOut
from app.services.team_service import TeamService

router = APIRouter(prefix="/teams", tags=["teams"])


@router.get("", response_model=list[TeamBriefOut])
async def list_teams(
    db: AsyncSession = Depends(get_db_session),
    _user: object = Depends(require_scope("generation:read")),
) -> list[TeamBriefOut]:
    # 裸 list，对齐 GET /api/v1/projects 风格（两个发现页筛选字典端点保持一致形态）。
    svc = TeamService(session=db)
    return await svc.list_team_briefs()
