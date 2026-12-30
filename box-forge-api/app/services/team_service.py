"""团队管理 service（F6）：层级树查询 / 一二级 CRUD / 批量编入 / 移出 / 范围鉴权。

地基复用：`org.apply_team_assignment` / `clear_team_assignment`（内存改字段）、
`audit_service.write_audit`（随事务一同提交）、`deps.can_manage_primary_team`（纯函数范围判定）。
每个写方法 = 一个事务，末尾统一 `await session.commit()`，保证业务变更与审计行原子。
"""

from __future__ import annotations

import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.canvas.eligibility import CANVAS_SWITCH_ADMIN_ONLY
from app.deps import can_manage_primary_team
from app.features.service import FeatureAccessService
from app.models import TeamPrimary, TeamSecondary, User
from app.schemas.admin_team import (
    PrimaryTeamNode,
    SecondaryTeamNode,
    TeamMemberOut,
    TeamTreeOut,
)
from app.schemas.team import SecondaryTeamBriefOut, TeamBriefOut
from app.services import org
from app.services.audit_service import write_audit
from app.services.display_names import resolve_display_name
from app.settings import Settings, get_settings


def _normalize(name: str) -> str:
    return name.strip().lower()


def _clean_name(name: str) -> str:
    clean = name.strip()
    if not clean:
        raise ValueError("团队名称不能为空")
    return clean


class TeamService:
    def __init__(self, *, session: AsyncSession, settings: Settings | None = None) -> None:
        self._session = session
        self._settings = settings

    async def _primary_of_secondary(self, secondary_id: uuid.UUID) -> TeamSecondary:
        """解析二级团队（含其 primary_team_id），不存在抛 LookupError。"""
        sec = await self._session.scalar(
            select(TeamSecondary).where(TeamSecondary.id == secondary_id)
        )
        if sec is None:
            raise LookupError(f"secondary team {secondary_id} not found")
        return sec

    async def list_team_briefs(self) -> list[TeamBriefOut]:
        """All primary teams with secondaries, name-sorted for public filters.

        Discover lets users choose either a whole primary team or a precise
        secondary team, so the public dictionary keeps the hierarchy intact.
        """
        primaries = (
            (await self._session.execute(select(TeamPrimary).order_by(TeamPrimary.name)))
            .scalars()
            .all()
        )
        secondaries = (
            (await self._session.execute(select(TeamSecondary).order_by(TeamSecondary.name)))
            .scalars()
            .all()
        )
        secondaries_by_primary: dict[uuid.UUID, list[SecondaryTeamBriefOut]] = {}
        for sec in secondaries:
            secondaries_by_primary.setdefault(sec.primary_team_id, []).append(
                SecondaryTeamBriefOut.model_validate(sec)
            )
        return [
            TeamBriefOut(
                id=team.id,
                name=team.name,
                color=team.color,
                secondary_teams=secondaries_by_primary.get(team.id, []),
            )
            for team in primaries
        ]

    async def get_tree(self, actor: User) -> TeamTreeOut:
        """按范围返回层级树。system_admin 全部一级；team_admin 仅其 managed 那棵。"""
        stmt = select(TeamPrimary).order_by(TeamPrimary.created_at)
        if actor.role != "system_admin":
            stmt = stmt.where(TeamPrimary.id == actor.managed_primary_team_id)
        primaries = (await self._session.execute(stmt)).scalars().all()

        secondaries = (
            (await self._session.execute(select(TeamSecondary).order_by(TeamSecondary.created_at)))
            .scalars()
            .all()
        )
        # 成员计数 / 列表口径与删除前置（_session.scalar has_member）保持一致：
        # 任何归属该团队的用户（含 status='disabled'）都经 FK 阻止删除，必须算进成员，
        # 否则「仅含已停用成员」的团队会显示 0、前端放行删除、后端再 409。
        members = (
            (await self._session.execute(select(User).where(User.secondary_team_id.isnot(None))))
            .scalars()
            .all()
        )

        members_by_secondary: dict[uuid.UUID, list[TeamMemberOut]] = {}
        for u in members:
            assert u.secondary_team_id is not None
            members_by_secondary.setdefault(u.secondary_team_id, []).append(
                TeamMemberOut(
                    id=u.id,
                    name=resolve_display_name(u.name, u.en_name),
                    initials=u.initials,
                    email=u.email,
                    feishu_open_id=u.feishu_open_id,
                    role=u.role,
                    status=u.status,
                    avatar_url=u.avatar_url,
                    secondary_team_id=u.secondary_team_id,
                )
            )

        primary_counts = await self._member_counts_by(User.primary_team_id)
        secondary_counts = await self._member_counts_by(User.secondary_team_id)

        secondaries_by_primary: dict[uuid.UUID, list[TeamSecondary]] = {}
        for sec in secondaries:
            secondaries_by_primary.setdefault(sec.primary_team_id, []).append(sec)

        nodes: list[PrimaryTeamNode] = []
        for p in primaries:
            sec_nodes = [
                SecondaryTeamNode(
                    id=sec.id,
                    name=sec.name,
                    color=sec.color,
                    member_count=secondary_counts.get(sec.id, 0),
                    members=members_by_secondary.get(sec.id, []),
                    canvas_enabled=sec.canvas_enabled,
                )
                for sec in secondaries_by_primary.get(p.id, [])
            ]
            nodes.append(
                PrimaryTeamNode(
                    id=p.id,
                    name=p.name,
                    color=p.color,
                    description=p.description,
                    can_manage=can_manage_primary_team(actor, p.id),
                    member_count=primary_counts.get(p.id, 0),
                    secondary_teams=sec_nodes,
                )
            )

        return TeamTreeOut(
            can_create_primary=actor.role == "system_admin",
            primary_teams=nodes,
        )

    async def _member_counts_by(
        self, column: InstrumentedAttribute[uuid.UUID | None]
    ) -> dict[uuid.UUID, int]:
        """按团队列分组数成员（全 status，与删除前置同口径）。"""
        rows = (
            await self._session.execute(
                select(column, func.count()).where(column.isnot(None)).group_by(column)
            )
        ).all()
        return {team_id: count for team_id, count in rows}

    async def _assert_primary_name_free(
        self, normalized: str, *, exclude_id: uuid.UUID | None = None
    ) -> None:
        stmt = select(TeamPrimary.id).where(TeamPrimary.name_normalized == normalized)
        if exclude_id is not None:
            stmt = stmt.where(TeamPrimary.id != exclude_id)
        if await self._session.scalar(stmt) is not None:
            raise ValueError("该一级团队名已存在")

    async def _assert_secondary_name_free(
        self,
        primary_id: uuid.UUID,
        normalized: str,
        *,
        exclude_id: uuid.UUID | None = None,
    ) -> None:
        stmt = select(TeamSecondary.id).where(
            TeamSecondary.primary_team_id == primary_id,
            TeamSecondary.name_normalized == normalized,
        )
        if exclude_id is not None:
            stmt = stmt.where(TeamSecondary.id != exclude_id)
        if await self._session.scalar(stmt) is not None:
            raise ValueError("该一级团队下已有同名二级团队")

    async def create_primary(self, actor: User, name: str) -> TeamPrimary:
        name = _clean_name(name)
        normalized = _normalize(name)
        await self._assert_primary_name_free(normalized)
        team = TeamPrimary(name=name, name_normalized=normalized)
        self._session.add(team)
        await self._session.flush()
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="team_primary.create",
            target_type="team_primary",
            target_id=str(team.id),
            after={"name": name},
        )
        await self._session.commit()
        await self._session.refresh(team)
        return team

    async def update_primary_name(
        self, actor: User, primary_id: uuid.UUID, name: str
    ) -> TeamPrimary:
        team = await self._session.scalar(select(TeamPrimary).where(TeamPrimary.id == primary_id))
        if team is None:
            raise LookupError(f"primary team {primary_id} not found")
        clean = _clean_name(name)
        normalized = _normalize(clean)
        await self._assert_primary_name_free(normalized, exclude_id=team.id)
        before = {"name": team.name}
        team.name = clean
        team.name_normalized = normalized
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="team_primary.update",
            target_type="team_primary",
            target_id=str(team.id),
            before=before,
            after={"name": clean},
        )
        await self._session.commit()
        await self._session.refresh(team)
        return team

    async def delete_primary(self, actor: User, primary_id: uuid.UUID) -> None:
        team = await self._session.scalar(select(TeamPrimary).where(TeamPrimary.id == primary_id))
        if team is None:
            raise LookupError(f"primary team {primary_id} not found")
        has_secondary = await self._session.scalar(
            select(TeamSecondary.id).where(TeamSecondary.primary_team_id == primary_id).limit(1)
        )
        has_member = await self._session.scalar(
            select(User.id).where(User.primary_team_id == primary_id).limit(1)
        )
        if has_secondary is not None or has_member is not None:
            raise ValueError("请先清空该一级团队下的二级团队和成员")
        before = {"name": team.name}
        await self._session.delete(team)
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="team_primary.delete",
            target_type="team_primary",
            target_id=str(primary_id),
            before=before,
        )
        await self._session.commit()

    async def create_secondary(
        self, actor: User, primary_id: uuid.UUID, name: str
    ) -> TeamSecondary:
        parent = await self._session.scalar(select(TeamPrimary).where(TeamPrimary.id == primary_id))
        if parent is None:
            raise LookupError(f"primary team {primary_id} not found")
        if not can_manage_primary_team(actor, primary_id):
            raise PermissionError("无权在该一级团队下创建二级团队")
        name = _clean_name(name)
        normalized = _normalize(name)
        await self._assert_secondary_name_free(primary_id, normalized)
        team = TeamSecondary(primary_team_id=primary_id, name=name, name_normalized=normalized)
        self._session.add(team)
        await self._session.flush()
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="team_secondary.create",
            target_type="team_secondary",
            target_id=str(team.id),
            after={"name": name, "primary_team_id": str(primary_id)},
        )
        await self._session.commit()
        await self._session.refresh(team)
        return team

    async def update_secondary_name(
        self, actor: User, secondary_id: uuid.UUID, name: str
    ) -> TeamSecondary:
        sec = await self._primary_of_secondary(secondary_id)
        if not can_manage_primary_team(actor, sec.primary_team_id):
            raise PermissionError("无权修改该二级团队")
        clean = _clean_name(name)
        normalized = _normalize(clean)
        await self._assert_secondary_name_free(sec.primary_team_id, normalized, exclude_id=sec.id)
        before = {"name": sec.name, "primary_team_id": str(sec.primary_team_id)}
        sec.name = clean
        sec.name_normalized = normalized
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="team_secondary.update",
            target_type="team_secondary",
            target_id=str(sec.id),
            before=before,
            after={"name": clean, "primary_team_id": str(sec.primary_team_id)},
        )
        await self._session.commit()
        await self._session.refresh(sec)
        return sec

    async def set_secondary_canvas(
        self, actor: User, secondary_id: uuid.UUID, enabled: bool
    ) -> TeamSecondary:
        sec = await self._primary_of_secondary(secondary_id)
        # 试点只由系统管理员开关（K-10；用户 2026-09-29 确认）
        if actor.role != "system_admin":
            raise PermissionError(CANVAS_SWITCH_ADMIN_ONLY)
        await FeatureAccessService(self._session, self._settings or get_settings()).set_team_access(
            actor, secondary_id, "canvas", enabled
        )
        await self._session.commit()
        await self._session.refresh(sec)
        return sec

    async def delete_secondary(self, actor: User, secondary_id: uuid.UUID) -> None:
        sec = await self._primary_of_secondary(secondary_id)
        if not can_manage_primary_team(actor, sec.primary_team_id):
            raise PermissionError("无权删除该二级团队")
        has_member = await self._session.scalar(
            select(User.id).where(User.secondary_team_id == secondary_id).limit(1)
        )
        if has_member is not None:
            raise ValueError("请先清空该二级团队下的成员")
        before = {"name": sec.name, "primary_team_id": str(sec.primary_team_id)}
        await self._session.delete(sec)
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="team_secondary.delete",
            target_type="team_secondary",
            target_id=str(secondary_id),
            before=before,
        )
        await self._session.commit()

    async def list_unassigned(self, search: str | None) -> list[User]:
        """全局无团队池：status='active' 且 secondary_team_id IS NULL，可按搜索过滤。"""
        stmt = select(User).where(User.status == "active", User.secondary_team_id.is_(None))
        if search is not None:
            term = search.strip()
            if term:
                like = f"{term}%"
                stmt = stmt.where(
                    or_(
                        User.name.ilike(like),
                        User.en_name.ilike(like),
                        User.email.ilike(like),
                        User.initials.ilike(like),
                    )
                )
        stmt = stmt.order_by(User.name)
        return list((await self._session.execute(stmt)).scalars().all())

    async def bulk_add(
        self, actor: User, secondary_id: uuid.UUID, user_ids: list[uuid.UUID]
    ) -> tuple[list[uuid.UUID], list[uuid.UUID]]:
        """把无团队用户批量编入二级团队。已有团队 / 不存在的 id 落 skipped，不报错整批。"""
        sec = await self._primary_of_secondary(secondary_id)
        if not can_manage_primary_team(actor, sec.primary_team_id):
            raise PermissionError("无权向该二级团队添加成员")

        users = (
            (await self._session.execute(select(User).where(User.id.in_(user_ids)))).scalars().all()
        )
        by_id = {u.id: u for u in users}

        assigned: list[uuid.UUID] = []
        skipped: list[uuid.UUID] = []
        for uid in user_ids:
            user = by_id.get(uid)
            if user is None or user.secondary_team_id is not None:
                skipped.append(uid)
                continue
            org.apply_team_assignment(
                user, primary_team_id=sec.primary_team_id, secondary_team_id=secondary_id
            )
            assigned.append(uid)
            await write_audit(
                self._session,
                actor_user_id=actor.id,
                action="user.team.assign",
                target_type="user",
                target_id=str(uid),
                after={
                    "primary_team_id": str(sec.primary_team_id),
                    "secondary_team_id": str(secondary_id),
                },
            )

        await self._session.commit()
        return assigned, skipped

    async def remove_member(self, actor: User, user_id: uuid.UUID) -> None:
        """把成员移出团队（回无团队）；不改 role / managed_primary（ADR-8）。"""
        user = await self._session.scalar(select(User).where(User.id == user_id))
        if user is None or user.primary_team_id is None:
            raise LookupError(f"user {user_id} not in any team")
        if not can_manage_primary_team(actor, user.primary_team_id):
            raise PermissionError("无权移出该成员")
        before = {
            "primary_team_id": str(user.primary_team_id),
            "secondary_team_id": str(user.secondary_team_id)
            if user.secondary_team_id is not None
            else None,
        }
        org.clear_team_assignment(user)
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="user.team.clear",
            target_type="user",
            target_id=str(user_id),
            before=before,
        )
        await self._session.commit()
