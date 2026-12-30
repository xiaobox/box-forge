"""Web-session feature access management; services flush, routes commit once."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, get_settings_dep, require_browser_user
from app.features.service import FeatureAccessService
from app.models import User
from app.schemas.feature_access import (
    FeatureAccessPageOut,
    FeatureCatalogOut,
    FeatureSetIn,
    FeatureTeamAccessRow,
    FeatureUserAccessRow,
    TeamFeatureAccessOut,
    UserFeatureAccessOut,
)
from app.settings import Settings

router = APIRouter(tags=["admin-features"])


@router.get("/features", response_model=FeatureCatalogOut)
async def list_features(
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> FeatureCatalogOut:
    return await FeatureAccessService(session, settings).list_catalog(user)


@router.get("/features/{key}/access", response_model=FeatureAccessPageOut)
async def list_feature_access(
    key: str,
    subject_type: Literal["user", "secondary_team"] = Query(),
    q: str = Query(default="", max_length=60, pattern="^[^\\x00]*$"),
    grant: Literal["all", "granted"] = Query(default="all"),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> FeatureAccessPageOut:
    return await FeatureAccessService(session, settings).list_access(
        user, key, subject_type=subject_type, q=q, grant=grant, cursor=cursor, limit=limit
    )


@router.get("/feature-access/users/{id}", response_model=UserFeatureAccessOut)
async def get_user_feature_access(
    id: UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> UserFeatureAccessOut:
    return await FeatureAccessService(session, settings).get_user_access(user, id)


@router.get("/feature-access/secondary-teams/{id}", response_model=TeamFeatureAccessOut)
async def get_team_feature_access(
    id: UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> TeamFeatureAccessOut:
    return await FeatureAccessService(session, settings).get_team_access(user, id)


@router.put("/features/{key}/access/users/{id}", response_model=FeatureUserAccessRow)
async def set_user_feature_access(
    key: str,
    id: UUID,
    payload: FeatureSetIn,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> FeatureUserAccessRow:
    try:
        result = await FeatureAccessService(session, settings).set_user_access(
            user, id, key, payload.enabled
        )
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    return result


@router.put("/features/{key}/access/secondary-teams/{id}", response_model=FeatureTeamAccessRow)
async def set_team_feature_access(
    key: str,
    id: UUID,
    payload: FeatureSetIn,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> FeatureTeamAccessRow:
    try:
        result = await FeatureAccessService(session, settings).set_team_access(
            user, id, key, payload.enabled
        )
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    return result
