"""用户管理查询服务（F5）：管理中心用户列表 + 分页 + 搜索 + 角色/团队筛选。

团队模型 ADR-2：用户至多一个二级团队，`secondary_team_id` 是归属真值，
`primary_team_id` 为去规范化冗余。team_id 过滤命中主团队**或**副团队。

User 与 Team 之间是裸 FK 列（无 ORM relationship），故用显式 LEFT JOIN
一次取齐主/副团队名，避免 N+1。
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import cast

from sqlalchemy import Select, func, or_, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.features.service import FeatureAccessService
from app.models import ApiToken, TeamPrimary, TeamSecondary, User
from app.services import org
from app.services.audit_service import write_audit
from app.services.display_names import resolve_display_name
from app.settings import Settings, get_settings


@dataclass(frozen=True)
class TeamRefRow:
    id: uuid.UUID
    name: str


@dataclass(frozen=True)
class UserAdminRow:
    id: uuid.UUID
    display_name: str
    feishu_open_id: str
    avatar_url: str | None
    role: str
    status: str
    initials: str | None
    primary_team: TeamRefRow | None
    secondary_teams: list[TeamRefRow]
    created_at: datetime
    canvas_enabled: bool = False


@dataclass(frozen=True)
class UserListResult:
    items: list[UserAdminRow]
    total: int


class UserService:
    def __init__(self, *, session: AsyncSession, settings: Settings | None = None) -> None:
        self.session = session
        self._settings = settings

    def _apply_filters(
        self,
        stmt: Select,  # type: ignore[type-arg]
        *,
        q: str | None,
        role: str | None,
        team_id: uuid.UUID | None,
    ) -> Select:  # type: ignore[type-arg]
        if q:
            like = f"%{q}%"
            stmt = stmt.where(
                or_(
                    User.name.ilike(like),
                    User.en_name.ilike(like),
                    User.feishu_open_id.ilike(like),
                )
            )
        if role:
            stmt = stmt.where(User.role == role)
        if team_id is not None:
            stmt = stmt.where(
                or_(User.primary_team_id == team_id, User.secondary_team_id == team_id)
            )
        return stmt

    async def list_users(
        self,
        *,
        q: str | None = None,
        role: str | None = None,
        team_id: uuid.UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> UserListResult:
        count_stmt = self._apply_filters(
            select(func.count()).select_from(User), q=q, role=role, team_id=team_id
        )
        total = int((await self.session.execute(count_stmt)).scalar_one())

        rows_stmt = (
            self._apply_filters(
                select(
                    User,
                    TeamPrimary.id,
                    TeamPrimary.name,
                    TeamSecondary.id,
                    TeamSecondary.name,
                )
                .outerjoin(TeamPrimary, User.primary_team_id == TeamPrimary.id)
                .outerjoin(TeamSecondary, User.secondary_team_id == TeamSecondary.id),
                q=q,
                role=role,
                team_id=team_id,
            )
            # 稳定排序：新用户在前，id 兜底打破并列
            .order_by(User.created_at.desc(), User.id.asc())
            .limit(limit)
            .offset(offset)
        )

        result = await self.session.execute(rows_stmt)
        items = [
            self._assemble_row(user, ptid, pname, stid, sname)
            for user, ptid, pname, stid, sname in result.all()
        ]
        return UserListResult(items=items, total=total)

    @staticmethod
    def _assemble_row(
        user: User,
        ptid: uuid.UUID | None,
        pname: str | None,
        stid: uuid.UUID | None,
        sname: str | None,
    ) -> UserAdminRow:
        primary = (
            TeamRefRow(id=ptid, name=pname) if ptid is not None and pname is not None else None
        )
        secondary = (
            [TeamRefRow(id=stid, name=sname)] if stid is not None and sname is not None else []
        )
        return UserAdminRow(
            id=user.id,
            display_name=resolve_display_name(user.name, user.en_name),
            feishu_open_id=user.feishu_open_id,
            avatar_url=user.avatar_url,
            role=user.role,
            status=user.status,
            initials=user.initials,
            primary_team=primary,
            secondary_teams=secondary,
            created_at=user.created_at,
            canvas_enabled=bool(user.canvas_enabled),
        )

    async def _project_row(self, user_id: uuid.UUID) -> UserAdminRow:
        """单用户投影：与 list 同款 LEFT JOIN 取齐主/副团队名。"""
        stmt = (
            select(
                User,
                TeamPrimary.id,
                TeamPrimary.name,
                TeamSecondary.id,
                TeamSecondary.name,
            )
            .outerjoin(TeamPrimary, User.primary_team_id == TeamPrimary.id)
            .outerjoin(TeamSecondary, User.secondary_team_id == TeamSecondary.id)
            .where(User.id == user_id)
        )
        row = (await self.session.execute(stmt)).first()
        if row is None:
            raise LookupError(f"user {user_id} not found")
        user, ptid, pname, stid, sname = row
        return self._assemble_row(user, ptid, pname, stid, sname)

    async def _get_user(self, user_id: uuid.UUID) -> User:
        user = await self.session.get(User, user_id)
        if user is None:
            raise LookupError(f"user {user_id} not found")
        return user

    async def update_role(
        self,
        *,
        actor: User,
        user_id: uuid.UUID,
        role: str,
    ) -> UserAdminRow:
        """改用户角色。末位 system_admin 保护 + 禁自改（ADR-4）。

        团队管理员的管辖范围 = TA 自己所在的一级团队（单一真源，不再单独指定）：
        提为 team_admin 时自动取 primary_team_id；TA 还在无团队池则先要求分配团队。
        改成其它角色清空 managed。
        """
        user = await self._get_user(user_id)

        if user_id == actor.id:
            raise ValueError("不能修改自己的角色")

        if user.role == "system_admin" and user.status == "active" and role != "system_admin":
            admin_count = int(
                (
                    await self.session.execute(
                        select(func.count())
                        .select_from(User)
                        .where(User.role == "system_admin", User.status == "active")
                    )
                ).scalar_one()
            )
            if admin_count == 1:
                raise ValueError("至少保留一名系统管理员")

        before = {
            "role": user.role,
            "managed_primary_team_id": (
                str(user.managed_primary_team_id)
                if user.managed_primary_team_id is not None
                else None
            ),
        }

        if role == "team_admin":
            if user.primary_team_id is None:
                raise ValueError("请先给该成员分配一级团队，再设为团队管理员")
            user.role = role
            user.managed_primary_team_id = user.primary_team_id
        else:
            user.role = role
            user.managed_primary_team_id = None

        org.validate_role_invariants(user)
        await self.session.flush()
        after = {
            "role": user.role,
            "managed_primary_team_id": (
                str(user.managed_primary_team_id)
                if user.managed_primary_team_id is not None
                else None
            ),
        }
        await write_audit(
            self.session,
            actor_user_id=actor.id,
            action="user.role.update",
            target_type="user",
            target_id=str(user_id),
            before=before,
            after=after,
        )
        await self.session.commit()
        return await self._project_row(user_id)

    async def update_status(
        self,
        *,
        actor: User,
        user_id: uuid.UUID,
        status: str,
        admin_open_ids: frozenset[str],
    ) -> UserAdminRow:
        """停用 / 重新启用账号（spec 2026-08-04 §3.1）。

        保护规则：禁停自己 / 破玻璃白名单成员禁停 / 末位活跃 system_admin 保护。
        停用同事务撤销全部未撤销 PAT（status 门即时生效，撤销让语义一刀两断）；
        重新启用不恢复 token。幂等：目标已处于请求 status 时直接返回投影、不写审计。
        """
        user = await self._get_user(user_id)

        if user_id == actor.id:
            raise ValueError("不能停用自己的账号")

        if user.status == status:
            return await self._project_row(user_id)

        before = {"status": user.status}

        if status == "disabled":
            if user.feishu_open_id in admin_open_ids:
                raise ValueError("该成员在系统引导名单中，请先联系运维将其移出配置")
            if user.role == "system_admin":
                active_admins = int(
                    (
                        await self.session.execute(
                            select(func.count())
                            .select_from(User)
                            .where(User.role == "system_admin", User.status == "active")
                        )
                    ).scalar_one()
                )
                if active_admins == 1:
                    raise ValueError("至少保留一名系统管理员")
            user.status = "disabled"
            revoke_result = cast(
                CursorResult[tuple[()]],
                await self.session.execute(
                    update(ApiToken)
                    .where(ApiToken.owner_user_id == user_id, ApiToken.revoked_at.is_(None))
                    .values(revoked_at=datetime.now(UTC))
                ),
            )
            after: dict[str, object] = {
                "status": "disabled",
                "revoked_token_count": int(revoke_result.rowcount or 0),
            }
        else:
            user.status = "active"
            after = {"status": "active"}

        await self.session.flush()
        await write_audit(
            self.session,
            actor_user_id=actor.id,
            action="user.status.update",
            target_type="user",
            target_id=str(user_id),
            before=before,
            after=after,
        )
        await self.session.commit()
        return await self._project_row(user_id)

    async def set_canvas(self, *, actor: User, user_id: uuid.UUID, enabled: bool) -> User:
        """系统管理员给单个成员开通 / 关闭画布（第 4 批，计划 C47）。同值重复设置也写审计，
        与团队开关一致；不看总开关（总开关关时也能预先开通）。"""
        user = await self._get_user(user_id)
        await FeatureAccessService(self.session, self._settings or get_settings()).set_user_access(
            actor, user_id, "canvas", enabled
        )
        await self.session.commit()
        return user

    async def change_team(
        self,
        *,
        actor: User,
        user_id: uuid.UUID,
        secondary_team_id: uuid.UUID | None,
    ) -> UserAdminRow:
        """改用户团队归属。非空 = 级联换组（team_admin 的管辖范围随之同步）；
        null = 移出回无团队。团队管理员不能移出团队——管不了任何团队的管理员是非法态。"""
        user = await self._get_user(user_id)

        if secondary_team_id is not None:
            sec = await self.session.get(TeamSecondary, secondary_team_id)
            if sec is None:
                raise LookupError(f"secondary team {secondary_team_id} not found")
            org.apply_team_assignment(
                user,
                primary_team_id=sec.primary_team_id,
                secondary_team_id=secondary_team_id,
            )
            await self.session.flush()
            await write_audit(
                self.session,
                actor_user_id=actor.id,
                action="user.team.assign",
                target_type="user",
                target_id=str(user_id),
                after={
                    "primary_team_id": str(sec.primary_team_id),
                    "secondary_team_id": str(secondary_team_id),
                },
            )
        else:
            if user.role == "team_admin":
                raise ValueError("团队管理员不能移出团队，请先把 TA 改回成员，或换到其它一级团队")
            before = {
                "primary_team_id": (
                    str(user.primary_team_id) if user.primary_team_id is not None else None
                ),
                "secondary_team_id": (
                    str(user.secondary_team_id) if user.secondary_team_id is not None else None
                ),
            }
            org.clear_team_assignment(user)
            await self.session.flush()
            await write_audit(
                self.session,
                actor_user_id=actor.id,
                action="user.team.clear",
                target_type="user",
                target_id=str(user_id),
                before=before,
            )

        await self.session.commit()
        return await self._project_row(user_id)
