"""Scoped management projections and parent-locked, caller-committed grant writes."""

from collections.abc import Sequence
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import Uuid, any_, delete, exists, literal, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import ARRAY, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.features import catalog
from app.features.catalog import FeatureDefinition
from app.features.cursor import decode_cursor, encode_cursor, search_pattern, validate_query
from app.features.evaluation import evaluate_user_access
from app.features.facts import load_user_access_facts
from app.features.scope import AccessViewer, require_viewer, team_scope, user_scope
from app.models import FeatureAccessGrant, TeamPrimary, TeamSecondary, User
from app.schemas.feature_access import (
    FeatureAccessPageOut,
    FeatureCatalogItem,
    FeatureCatalogOut,
    FeatureTeamAccessItem,
    FeatureTeamAccessRow,
    FeatureTeamSubject,
    FeatureUserAccessItem,
    FeatureUserAccessRow,
    FeatureUserSubject,
    TeamFeatureAccessOut,
    UserFeatureAccessOut,
)
from app.services.audit_service import write_audit
from app.services.display_names import display_name_sql
from app.settings import Settings


class FeatureAccessService:
    def __init__(self, session: AsyncSession, settings: Settings):
        self.session = session
        self.settings = settings

    async def list_catalog(self, viewer: User) -> FeatureCatalogOut:
        access = await require_viewer(self.session, viewer)
        return FeatureCatalogOut(
            items=[
                FeatureCatalogItem(
                    key=f.key,
                    name=f.name,
                    description=f.description,
                    available=f.available,
                    open_to_all=f.open_to_all,
                    can_manage_access=access.can_manage,
                    can_admin_content=f.available and access.role in f.admin_content_roles,
                )
                for f in catalog.list_features(self.settings)
            ]
        )

    async def list_access(
        self,
        viewer: User,
        feature_key: str,
        *,
        subject_type: Literal["user", "secondary_team"],
        q: str,
        grant: Literal["all", "granted"],
        cursor: str | None,
        limit: int,
    ) -> FeatureAccessPageOut:
        access = await require_viewer(self.session, viewer)
        feature = catalog.require_feature(feature_key, self.settings)
        validate_query(subject_type, q, grant, limit)
        after = decode_cursor(cursor, feature_key, subject_type, q, grant)
        name = display_name_sql() if subject_type == "user" else TeamSecondary.name
        model = User if subject_type == "user" else TeamSecondary
        target_column = (
            FeatureAccessGrant.user_id
            if subject_type == "user"
            else FeatureAccessGrant.secondary_team_id
        )
        stmt = select(model.id, name.label("name")).where(
            user_scope(access) if subject_type == "user" else team_scope(access)
        )
        if q:
            match = name.ilike(search_pattern(q), escape="\\")
            stmt = stmt.where(
                or_(match, User.email.ilike(search_pattern(q), escape="\\"))
                if subject_type == "user"
                else match
            )
        if grant == "granted":
            stmt = stmt.where(
                exists().where(
                    target_column == model.id, FeatureAccessGrant.feature_key == feature_key
                )
            )
        if after is not None:
            stmt = stmt.where(
                tuple_(name, model.id)
                > tuple_(literal(after[0]), literal(after[1], type_=Uuid(as_uuid=True)))
            )
        rows = (await self.session.execute(stmt.order_by(name, model.id).limit(limit + 1))).all()
        visible = rows[:limit]
        ids = [r.id for r in visible]
        items: list[FeatureUserAccessRow | FeatureTeamAccessRow] = []
        if subject_type == "user":
            users = await self._user_projections(ids, access, [feature])
            items.extend(
                FeatureUserAccessRow(
                    subject_type="user", subject=users[r.id].subject, access=users[r.id].items[0]
                )
                for r in visible
                if r.id in users
            )
        else:
            teams = await self._team_projections(ids, access, [feature])
            items.extend(
                FeatureTeamAccessRow(
                    subject_type="secondary_team",
                    subject=teams[r.id].subject,
                    access=teams[r.id].items[0],
                )
                for r in visible
                if r.id in teams
            )
        next_cursor = (
            encode_cursor(feature_key, subject_type, q, grant, visible[-1].name, visible[-1].id)
            if len(rows) > limit
            else None
        )
        return FeatureAccessPageOut(items=items, next_cursor=next_cursor)

    async def get_user_access(self, viewer: User, target_id: UUID) -> UserFeatureAccessOut:
        access = await require_viewer(self.session, viewer)
        rows = await self._user_projections(
            [target_id], access, catalog.list_features(self.settings)
        )
        if target_id not in rows:
            raise HTTPException(status_code=404, detail="成员不存在")
        return rows[target_id]

    async def get_team_access(self, viewer: User, target_id: UUID) -> TeamFeatureAccessOut:
        access = await require_viewer(self.session, viewer)
        rows = await self._team_projections(
            [target_id], access, catalog.list_features(self.settings)
        )
        if target_id not in rows:
            raise HTTPException(status_code=404, detail="二级团队不存在")
        return rows[target_id]

    async def _user_projections(
        self, ids: Sequence[UUID], viewer: AccessViewer, features: Sequence[FeatureDefinition]
    ) -> dict[UUID, UserFeatureAccessOut]:
        if not ids:
            return {}
        rows = (
            await self.session.execute(
                select(
                    User,
                    display_name_sql().label("display_name"),
                    TeamPrimary.name.label("primary_name"),
                    TeamSecondary.name.label("secondary_name"),
                )
                .outerjoin(TeamPrimary, TeamPrimary.id == User.primary_team_id)
                .outerjoin(TeamSecondary, TeamSecondary.id == User.secondary_team_id)
                .where(
                    User.id == any_(literal(list(ids), type_=ARRAY(Uuid(as_uuid=True)))),
                    user_scope(viewer),
                )
                .execution_options(populate_existing=True)
            )
        ).all()
        facts = await load_user_access_facts(self.session, [r.User for r in rows])
        result = {}
        for row in rows:
            user = row.User
            items = []
            for feature in features:
                evaluated = evaluate_user_access(feature, facts[user.id])
                items.append(
                    FeatureUserAccessItem(
                        feature_key=feature.key,
                        granted_directly=evaluated.granted_directly,
                        can_use=evaluated.can_use,
                        sources=list(evaluated.sources),
                        blocked_reason=evaluated.blocked_reason,
                        can_edit=viewer.can_manage
                        and (user.role not in feature.default_roles or evaluated.granted_directly),
                    )
                )
            result[user.id] = UserFeatureAccessOut(
                subject=FeatureUserSubject(
                    id=user.id,
                    display_name=row.display_name,
                    email=user.email,
                    avatar_url=user.avatar_url,
                    role=user.role,
                    status=user.status,
                    primary_team_name=row.primary_name,
                    secondary_team_id=user.secondary_team_id,
                    secondary_team_name=row.secondary_name,
                ),
                items=items,
            )
        return result

    async def _team_projections(
        self, ids: Sequence[UUID], viewer: AccessViewer, features: Sequence[FeatureDefinition]
    ) -> dict[UUID, TeamFeatureAccessOut]:
        if not ids:
            return {}
        rows = (
            await self.session.execute(
                select(TeamSecondary, TeamPrimary.name.label("primary_name"))
                .join(TeamPrimary, TeamPrimary.id == TeamSecondary.primary_team_id)
                .where(
                    TeamSecondary.id == any_(literal(list(ids), type_=ARRAY(Uuid(as_uuid=True)))),
                    team_scope(viewer),
                )
                .execution_options(populate_existing=True)
            )
        ).all()
        allowed_ids = [r.TeamSecondary.id for r in rows]
        if not allowed_ids:
            return {}
        grants = set(
            (
                await self.session.execute(
                    select(
                        FeatureAccessGrant.secondary_team_id, FeatureAccessGrant.feature_key
                    ).where(
                        FeatureAccessGrant.secondary_team_id
                        == any_(literal(allowed_ids, type_=ARRAY(Uuid(as_uuid=True))))
                    )
                )
            ).all()
        )
        return {
            r.TeamSecondary.id: TeamFeatureAccessOut(
                subject=FeatureTeamSubject(
                    id=r.TeamSecondary.id,
                    name=r.TeamSecondary.name,
                    primary_team_id=r.TeamSecondary.primary_team_id,
                    primary_team_name=r.primary_name,
                ),
                items=[
                    FeatureTeamAccessItem(
                        feature_key=f.key,
                        granted_directly=(r.TeamSecondary.id, f.key) in grants,
                        available=f.available,
                        open_to_all=f.open_to_all,
                        can_edit=viewer.can_manage,
                    )
                    for f in features
                ],
            )
            for r in rows
        }

    async def set_user_access(
        self, actor: User, target_id: UUID, feature_key: str, enabled: bool
    ) -> FeatureUserAccessRow:
        viewer = await require_viewer(self.session, actor, write=True)
        feature = catalog.require_feature(feature_key, self.settings)
        target = (
            await self.session.execute(
                select(User)
                .where(User.id == target_id)
                .with_for_update(key_share=True)
                .execution_options(populate_existing=True)
            )
        ).scalar_one_or_none()
        if target is None:
            raise HTTPException(status_code=404, detail="成员不存在")
        await self._set_grant(actor.id, target, feature_key, enabled)
        projected = (await self._user_projections([target_id], viewer, [feature]))[target_id]
        return FeatureUserAccessRow(
            subject_type="user", subject=projected.subject, access=projected.items[0]
        )

    async def set_team_access(
        self, actor: User, target_id: UUID, feature_key: str, enabled: bool
    ) -> FeatureTeamAccessRow:
        viewer = await require_viewer(self.session, actor, write=True)
        feature = catalog.require_feature(feature_key, self.settings)
        target = (
            await self.session.execute(
                select(TeamSecondary)
                .where(TeamSecondary.id == target_id)
                .with_for_update(key_share=True)
                .execution_options(populate_existing=True)
            )
        ).scalar_one_or_none()
        if target is None:
            raise HTTPException(status_code=404, detail="二级团队不存在")
        await self._set_grant(actor.id, target, feature_key, enabled)
        projected = (await self._team_projections([target_id], viewer, [feature]))[target_id]
        return FeatureTeamAccessRow(
            subject_type="secondary_team", subject=projected.subject, access=projected.items[0]
        )

    async def _set_grant(
        self, actor_id: UUID, target: User | TeamSecondary, key: str, enabled: bool
    ) -> None:
        is_user = isinstance(target, User)
        column = FeatureAccessGrant.user_id if is_user else FeatureAccessGrant.secondary_team_id
        condition = (column == target.id) & (FeatureAccessGrant.feature_key == key)
        if key == "canvas":
            before: dict[str, str | bool] = {"canvas_enabled": bool(target.canvas_enabled)}
            after: dict[str, str | bool] = {"canvas_enabled": enabled}
            model = User if is_user else TeamSecondary
            # Execute even for identical values so the frozen parent -> grant bridge runs.
            await self.session.execute(
                update(model).where(model.id == target.id).values(canvas_enabled=enabled)
            )
            action = "user.canvas" if is_user else "team_secondary.canvas"
        else:
            had_grant = await self.session.scalar(select(exists().where(condition)))
            before = {"feature_key": key, "enabled": bool(had_grant)}
            after = {"feature_key": key, "enabled": enabled}
            if enabled:
                await self.session.execute(
                    insert(FeatureAccessGrant)
                    .values(
                        feature_key=key,
                        user_id=target.id if is_user else None,
                        secondary_team_id=None if is_user else target.id,
                    )
                    .on_conflict_do_nothing(
                        index_elements=[FeatureAccessGrant.feature_key, column],
                        index_where=column.is_not(None),
                    )
                )
            else:
                await self.session.execute(delete(FeatureAccessGrant).where(condition))
            action = "feature_access.user" if is_user else "feature_access.secondary_team"
        if enabled:
            await self.session.execute(
                update(FeatureAccessGrant).where(condition).values(updated_by=actor_id)
            )
        await write_audit(
            self.session,
            actor_user_id=actor_id,
            action=action,
            target_type="user" if is_user else "team_secondary",
            target_id=str(target.id),
            before=before,
            after=after,
        )
        await self.session.flush()
