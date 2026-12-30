"""管理中心 header 概览统计端点（system_admin 守卫）。

为顶栏 chips（项目 / 一级团队 / 二级团队 / 用户 / 模型）提供一次性计数。
范式对齐 app/services/discover_service.py 的 COUNT 查询。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, require_system_admin
from app.models import User
from app.models.project import Project
from app.models.team import TeamPrimary, TeamSecondary
from app.schemas.admin_stats import AdminStatsOut
from app.services.model_visibility import build_enabled_models
from app.settings import Settings, get_settings

router = APIRouter(prefix="/stats", tags=["admin-stats"])


@router.get("", response_model=AdminStatsOut)
async def get_admin_stats(
    _admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
) -> AdminStatsOut:
    async def _count(stmt: Select[tuple[int]]) -> int:
        return int((await session.execute(stmt)).scalar_one())

    return AdminStatsOut(
        project_count=await _count(
            select(func.count()).select_from(Project).where(Project.status == "active")
        ),
        primary_team_count=await _count(select(func.count()).select_from(TeamPrimary)),
        secondary_team_count=await _count(select(func.count()).select_from(TeamSecondary)),
        user_count=await _count(select(func.count()).select_from(User)),
        model_count=len(build_enabled_models(settings)),
    )
