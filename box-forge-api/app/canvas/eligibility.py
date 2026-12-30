"""画布准入判断（纯判断，不依赖 FastAPI；spec §5.6 / K-10）。"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.features.facts import feature_user_flags
from app.models import User
from app.settings import Settings

CANVAS_NOT_ENABLED = "你所在的团队还没有开通画布，请联系管理员开通"
CANVAS_BROWSER_ONLY = "画布目前只能在网页里使用"
CANVAS_SWITCH_ADMIN_ONLY = "只有系统管理员可以开通或关闭画布"
CANVAS_ADMIN_ONLY = "只有团队管理员和系统管理员可以查看"
ADMIN_ROLES: frozenset[str] = frozenset({"team_admin", "system_admin"})


@dataclass(frozen=True)
class OwnerFacts:
    """归属人的「当前」身份（spec §10.1 / §10.4 按归属人当前团队判断）：
    画布与模版的维护、只读查看共用。"""

    id: uuid.UUID
    status: str
    primary_team_id: uuid.UUID | None


def owner_facts_of(user: User | None) -> OwnerFacts | None:
    return None if user is None else OwnerFacts(user.id, user.status, user.primary_team_id)


async def load_owner_facts(
    session: AsyncSession, owner_user_id: uuid.UUID | None
) -> OwnerFacts | None:
    """模版归属人的当前身份；系统模版（无归属人）为空。"""
    if owner_user_id is None:
        return None
    row = (
        await session.execute(
            select(User.id, User.status, User.primary_team_id).where(User.id == owner_user_id)
        )
    ).one_or_none()
    return OwnerFacts(row.id, row.status, row.primary_team_id) if row is not None else None


async def canvas_access_allowed(session: AsyncSession, user: User, settings: Settings) -> bool:
    """保留画布调用签名，使用统一功能授权计算（不回退旧组织列）。"""
    return (await feature_user_flags(session, user, settings))["canvas"]["can_use"]


def can_view_readonly(viewer: User, owner: User | OwnerFacts) -> bool:
    """管理员只读查看他人画布。

    system_admin 全部；team_admin 只看归属人当前一级团队 = 自己管辖一级团队的在职成员。
    """
    if viewer.role == "system_admin":
        return True
    return (
        viewer.role == "team_admin"
        and owner.status == "active"
        and owner.primary_team_id is not None
        and viewer.managed_primary_team_id == owner.primary_team_id
    )


def can_maintain_template(
    viewer: User, owner: OwnerFacts | None, *, viewer_pilot: bool, is_example: bool
) -> bool:
    """模版维护权（第 4 批 spec §10.1）。owner 为空 = 系统模版。
    示例（随代码发布的内置模版）任何人都不能维护（spec 2026-10-07 §7）。

    归属人分支：查看者就是归属人，且过了试点准入（viewer_pilot）。
    管理员分支（不看试点）：系统管理员维护全部；团队管理员维护归属人当前一级团队由自己管辖、
    且在职的个人模版（与只读查看同口径）。系统模版只有系统管理员。"""
    if is_example:
        return False
    if viewer.role == "system_admin":
        return True
    if owner is None:
        return False
    if owner.id == viewer.id and viewer_pilot:
        return True
    return viewer.role == "team_admin" and can_view_readonly(viewer, owner)
