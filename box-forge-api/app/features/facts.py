"""Batched current identities, grant sources and login feature flags."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import Uuid, any_, literal, or_, select
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.ext.asyncio import AsyncSession

from app.features import catalog
from app.features.evaluation import FeatureUserFlags, UserAccessFacts, evaluate_user_access
from app.models import FeatureAccessGrant, TeamPrimary, TeamSecondary, User
from app.services.display_names import display_name_sql
from app.settings import Settings


async def load_user_access_facts(
    session: AsyncSession, users: Sequence[User]
) -> dict[UUID, UserAccessFacts]:
    if not users:
        return {}
    # Scalar projections re-read current role/status/team without the ORM identity cache.
    rows = (
        await session.execute(
            select(
                User.id,
                User.status,
                User.role,
                User.secondary_team_id,
                User.managed_primary_team_id,
                display_name_sql().label("user_name"),
                TeamSecondary.name.label("secondary_team_name"),
                TeamPrimary.name.label("managed_primary_team_name"),
            )
            .outerjoin(TeamSecondary, TeamSecondary.id == User.secondary_team_id)
            .outerjoin(TeamPrimary, TeamPrimary.id == User.managed_primary_team_id)
            .where(User.id == any_(literal([u.id for u in users], type_=ARRAY(Uuid(as_uuid=True)))))
        )
    ).all()
    if not rows:
        return {}
    direct: dict[UUID, set[str]] = defaultdict(set)
    for user_id, key in await session.execute(
        select(FeatureAccessGrant.user_id, FeatureAccessGrant.feature_key).where(
            FeatureAccessGrant.user_id
            == any_(literal([row.id for row in rows], type_=ARRAY(Uuid(as_uuid=True))))
        )
    ):
        direct[user_id].add(key)
    own_ids = {row.secondary_team_id for row in rows if row.secondary_team_id is not None}
    managed_ids = {
        row.managed_primary_team_id for row in rows if row.managed_primary_team_id is not None
    }
    own: dict[UUID, set[str]] = defaultdict(set)
    managed: dict[UUID, set[str]] = defaultdict(set)
    if own_ids or managed_ids:
        for team_id, primary_id, key in await session.execute(
            select(TeamSecondary.id, TeamSecondary.primary_team_id, FeatureAccessGrant.feature_key)
            .join(FeatureAccessGrant, FeatureAccessGrant.secondary_team_id == TeamSecondary.id)
            .where(
                or_(
                    TeamSecondary.id
                    == any_(literal(list(own_ids), type_=ARRAY(Uuid(as_uuid=True)))),
                    TeamSecondary.primary_team_id
                    == any_(literal(list(managed_ids), type_=ARRAY(Uuid(as_uuid=True)))),
                )
            )
        ):
            own[team_id].add(key)
            managed[primary_id].add(key)
    return {
        row.id: UserAccessFacts(
            user_id=row.id,
            status=row.status,
            role=row.role,
            secondary_team_id=row.secondary_team_id,
            managed_primary_team_id=row.managed_primary_team_id,
            direct_features=frozenset(direct[row.id]),
            secondary_team_features=frozenset(own.get(row.secondary_team_id, ())),
            managed_team_features=frozenset(managed.get(row.managed_primary_team_id, ())),
            user_name=row.user_name,
            secondary_team_name=row.secondary_team_name,
            managed_primary_team_name=row.managed_primary_team_name,
        )
        for row in rows
    }


async def feature_user_flags(
    session: AsyncSession, user: User, settings: Settings
) -> dict[str, FeatureUserFlags]:
    loaded = await load_user_access_facts(session, [user])
    facts = loaded.get(user.id)
    flags: dict[str, FeatureUserFlags] = {}
    for feature in catalog.list_features(settings):
        active = facts is not None and facts.status == "active"
        flags[feature.key] = FeatureUserFlags(
            can_use=facts is not None and evaluate_user_access(feature, facts).can_use,
            can_manage_access=active and facts is not None and facts.role == "system_admin",
            can_admin_content=active
            and feature.available
            and facts is not None
            and facts.role in feature.admin_content_roles,
        )
    return flags
