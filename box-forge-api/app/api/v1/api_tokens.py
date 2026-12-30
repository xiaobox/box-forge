"""API Token 路由（PAT 管理）。"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, get_settings_dep, require_browser_user
from app.models import User
from app.schemas.api_token import ApiTokenCreate, ApiTokenCreated, ApiTokenResponse
from app.services import api_token_service
from app.settings import Settings

router = APIRouter(prefix="/api-tokens", tags=["api-tokens"])


@router.get("", response_model=list[ApiTokenResponse])
async def list_tokens(
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[ApiTokenResponse]:
    rows = await api_token_service.list_user_tokens(session, user.id)
    return [ApiTokenResponse.model_validate(r) for r in rows]


@router.post("", response_model=ApiTokenCreated, status_code=status.HTTP_201_CREATED)
async def create_token(
    payload: ApiTokenCreate,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> ApiTokenCreated:
    # Validate upper bound for expires_in_days (pydantic handles ge=1; max is from settings)
    if (
        payload.expires_in_days is not None
        and payload.expires_in_days > settings.api_token_max_ttl_days
    ):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"expires_in_days must be between 1 and "
                f"{settings.api_token_max_ttl_days} (got {payload.expires_in_days})"
            ),
        )

    # Enforce per-user active token cap
    active_count = await api_token_service.count_active_tokens(session, user.id)
    if active_count >= settings.api_token_max_active_per_user:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=(
                "Maximum active tokens reached. Revoke an existing token before creating a new one."
            ),
        )

    row, plaintext = await api_token_service.create_token(
        session,
        owner_user_id=user.id,
        name=payload.name,
        expires_in_days=payload.expires_in_days,
        scopes=payload.scopes,
        jwt_secret=settings.jwt_secret.get_secret_value(),
        default_ttl_days=settings.api_token_default_ttl_days,
    )

    return ApiTokenCreated(
        id=row.id,
        name=row.name,
        token_prefix=row.token_prefix,
        token=plaintext,
        scopes=row.scopes,
        expires_at=row.expires_at,
    )


@router.delete("/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_token(
    token_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    # False = not found OR wrong owner → 404 (anti-probing per spec §4.5).
    # Already-revoked tokens: return True, original revoked_at preserved (no overwrite).
    ok = await api_token_service.revoke_token(session, token_id, owner_user_id=user.id)
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
