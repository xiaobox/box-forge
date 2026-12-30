"""API Token IO schemas。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.services.api_token_service import DEFAULT_SCOPES


class ApiTokenCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    # ge=1 enforced at schema level; upper bound (max_ttl_days) validated at route level
    expires_in_days: int | None = Field(default=None, ge=1)
    scopes: list[str] | None = Field(default=None)

    @field_validator("scopes")
    @classmethod
    def _validate_scopes(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        allowed = set(DEFAULT_SCOPES)
        invalid = [s for s in v if s not in allowed]
        if invalid:
            raise ValueError(f"Invalid scopes: {invalid!r}. Allowed: {sorted(allowed)}")
        return v


class ApiTokenCreated(BaseModel):
    """Returned once on POST — contains plaintext token. Never returned again."""

    id: uuid.UUID
    name: str
    token_prefix: str
    token: str  # full plaintext, one-time only
    scopes: list[str]
    expires_at: datetime | None

    model_config = {"from_attributes": True}


class ApiTokenResponse(BaseModel):
    """Returned by GET list — never contains plaintext."""

    id: uuid.UUID
    name: str
    token_prefix: str
    scopes: list[str]
    expires_at: datetime | None
    last_used_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}
