"""把 User ORM 投影成带团队名的 UserOut（生成页团队徽标 / 各处 /me 共享）。"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.features.facts import feature_user_flags
from app.models import TeamPrimary, TeamSecondary, User
from app.schemas.auth import UserOut
from app.services.display_names import resolve_display_name
from app.settings import Settings


async def build_user_out(session: AsyncSession, user: User, *, settings: Settings) -> UserOut:
    primary_name: str | None = None
    secondary_name: str | None = None
    if user.primary_team_id is not None:
        primary_name = await session.scalar(
            select(TeamPrimary.name).where(TeamPrimary.id == user.primary_team_id)
        )
    if user.secondary_team_id is not None:
        secondary_name = await session.scalar(
            select(TeamSecondary.name).where(TeamSecondary.id == user.secondary_team_id)
        )
    flags = await feature_user_flags(session, user, settings)
    base = UserOut.model_validate(user)
    return base.model_copy(
        update={
            "name": resolve_display_name(user.name, user.en_name),
            "primary_team_name": primary_name,
            "secondary_team_name": secondary_name,
            "canvas_enabled": flags["canvas"]["can_use"],
            "canvas_admin": flags["canvas"]["can_admin_content"],
            "feature_access": flags,
        }
    )
