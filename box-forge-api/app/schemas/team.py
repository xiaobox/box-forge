"""Public team brief schemas (F10 — discover filter dropdowns)."""

from __future__ import annotations

import uuid

from pydantic import BaseModel, ConfigDict, Field


class SecondaryTeamBriefOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    color: str | None = None


class TeamBriefOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    color: str | None = None
    secondary_teams: list[SecondaryTeamBriefOut] = Field(default_factory=list)
