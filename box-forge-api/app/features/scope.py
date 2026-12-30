"""Current administrator identity and SQL predicates for visible subjects."""

from dataclasses import dataclass
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, false, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import TeamSecondary, User


@dataclass(frozen=True)
class AccessViewer:
    role: str
    managed_primary_team_id: UUID | None

    @property
    def can_manage(self) -> bool:
        return self.role == "system_admin"


async def require_viewer(
    session: AsyncSession, viewer: User, *, write: bool = False
) -> AccessViewer:
    row = (
        await session.execute(
            select(User.role, User.status, User.managed_primary_team_id).where(User.id == viewer.id)
        )
    ).one_or_none()
    if row is None or row.status != "active" or row.role not in ("system_admin", "team_admin"):
        raise HTTPException(status_code=403, detail="只有管理员可以查看功能权限")
    result = AccessViewer(row.role, row.managed_primary_team_id)
    if write and not result.can_manage:
        raise HTTPException(status_code=403, detail="只有系统管理员可以配置开放范围")
    return result


def user_scope(viewer: AccessViewer) -> ColumnElement[bool]:
    if viewer.can_manage:
        return true()
    if viewer.managed_primary_team_id is None:
        return false()
    return and_(User.status == "active", User.primary_team_id == viewer.managed_primary_team_id)


def team_scope(viewer: AccessViewer) -> ColumnElement[bool]:
    if viewer.can_manage:
        return true()
    if viewer.managed_primary_team_id is None:
        return false()
    return TeamSecondary.primary_team_id == viewer.managed_primary_team_id
