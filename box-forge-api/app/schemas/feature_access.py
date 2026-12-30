"""Shared feature management contracts for scoped queries and confirmed writes."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.features.evaluation import FeatureSource


class FeatureCatalogItem(BaseModel):
    key: str
    name: str
    description: str
    available: bool
    open_to_all: bool
    can_manage_access: bool
    can_admin_content: bool


class FeatureCatalogOut(BaseModel):
    items: list[FeatureCatalogItem]


class FeatureUserSubject(BaseModel):
    id: UUID
    display_name: str
    email: str | None
    avatar_url: str | None = None
    role: str
    status: Literal["active", "disabled"]
    primary_team_name: str | None
    secondary_team_id: UUID | None
    secondary_team_name: str | None


class FeatureTeamSubject(BaseModel):
    id: UUID
    name: str
    primary_team_id: UUID
    primary_team_name: str


class FeatureUserAccessItem(BaseModel):
    feature_key: str
    granted_directly: bool
    can_use: bool
    sources: list[FeatureSource]
    blocked_reason: Literal["account_disabled", "feature_unavailable", "not_granted"] | None
    can_edit: bool


class FeatureTeamAccessItem(BaseModel):
    feature_key: str
    granted_directly: bool
    available: bool
    open_to_all: bool
    can_edit: bool


class FeatureUserAccessRow(BaseModel):
    subject_type: Literal["user"]
    subject: FeatureUserSubject
    access: FeatureUserAccessItem


class FeatureTeamAccessRow(BaseModel):
    subject_type: Literal["secondary_team"]
    subject: FeatureTeamSubject
    access: FeatureTeamAccessItem


class FeatureAccessPageOut(BaseModel):
    items: list[
        Annotated[FeatureUserAccessRow | FeatureTeamAccessRow, Field(discriminator="subject_type")]
    ]
    next_cursor: str | None


class UserFeatureAccessOut(BaseModel):
    subject: FeatureUserSubject
    items: list[FeatureUserAccessItem]


class TeamFeatureAccessOut(BaseModel):
    subject: FeatureTeamSubject
    items: list[FeatureTeamAccessItem]


class FeatureSetIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
