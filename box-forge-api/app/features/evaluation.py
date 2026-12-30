"""Pure feature policy evaluation; resource permissions remain in their domains."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, TypedDict
from uuid import UUID

from app.features.catalog import FeatureDefinition


@dataclass(frozen=True)
class UserAccessFacts:
    user_id: UUID
    status: str
    role: str
    secondary_team_id: UUID | None
    managed_primary_team_id: UUID | None
    direct_features: frozenset[str]
    secondary_team_features: frozenset[str]
    managed_team_features: frozenset[str]
    user_name: str | None = None
    secondary_team_name: str | None = None
    managed_primary_team_name: str | None = None


@dataclass(frozen=True)
class FeatureSource:
    code: Literal[
        "open_to_all", "system_admin", "direct_user", "secondary_team", "managed_primary_team"
    ]
    subject_id: UUID | None = None
    subject_name: str | None = None


@dataclass(frozen=True)
class FeatureAccessResult:
    feature_key: str
    granted_directly: bool
    can_use: bool
    sources: tuple[FeatureSource, ...]
    blocked_reason: Literal["account_disabled", "feature_unavailable", "not_granted"] | None


class FeatureUserFlags(TypedDict):
    can_use: bool
    can_manage_access: bool
    can_admin_content: bool


def evaluate_user_access(feature: FeatureDefinition, facts: UserAccessFacts) -> FeatureAccessResult:
    sources: list[FeatureSource] = []
    granted_directly = feature.key in facts.direct_features
    if feature.open_to_all:
        sources.append(FeatureSource("open_to_all"))
    if facts.role == "system_admin" and "system_admin" in feature.default_roles:
        sources.append(FeatureSource("system_admin"))
    if granted_directly:
        sources.append(FeatureSource("direct_user", facts.user_id, facts.user_name))
    if facts.secondary_team_id is not None and feature.key in facts.secondary_team_features:
        sources.append(
            FeatureSource("secondary_team", facts.secondary_team_id, facts.secondary_team_name)
        )
    if (
        feature.allow_managed_team
        and facts.role == "team_admin"
        and facts.managed_primary_team_id is not None
        and feature.key in facts.managed_team_features
    ):
        sources.append(
            FeatureSource(
                "managed_primary_team",
                facts.managed_primary_team_id,
                facts.managed_primary_team_name,
            )
        )
    blocked_reason: Literal["account_disabled", "feature_unavailable", "not_granted"] | None
    if facts.status != "active":
        blocked_reason = "account_disabled"
    elif not feature.available:
        blocked_reason = "feature_unavailable"
    elif not sources:
        blocked_reason = "not_granted"
    else:
        blocked_reason = None
    return FeatureAccessResult(
        feature.key, granted_directly, blocked_reason is None, tuple(sources), blocked_reason
    )
