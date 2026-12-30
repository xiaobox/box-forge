"""团队管理路由（F6）：层级树 + 一二级 CRUD + 无团队池 + 批量编入 + 移出。

守卫基线 require_team_admin（member→403）；建/删一级再 require_system_admin；
二级 / 成员写操作的范围二次校验收在 TeamService（解析 primary 后 can_manage_primary_team）。
「开通画布」只许 system_admin：守卫仍用 require_team_admin，由 service 给 team_admin 中文 403。
错误映射对齐 collections.py：ValueError→409 / LookupError→404 / PermissionError→403。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, get_settings_dep, require_system_admin, require_team_admin
from app.models import User
from app.schemas.admin_team import (
    BulkAddMembersIn,
    BulkAddMembersOut,
    CreatePrimaryTeamIn,
    CreateSecondaryTeamIn,
    SecondaryCanvasOut,
    TeamTreeOut,
    UnassignedUserOut,
    UnassignedUsersOut,
    UpdateCanvasIn,
    UpdateTeamNameIn,
)
from app.services.display_names import resolve_display_name
from app.services.team_service import TeamService
from app.settings import Settings

router = APIRouter(prefix="/teams", tags=["admin-teams"])


class PrimaryTeamCreatedOut(BaseModel):
    id: uuid.UUID
    name: str


class SecondaryTeamCreatedOut(BaseModel):
    id: uuid.UUID
    name: str
    primary_team_id: uuid.UUID


@router.get("", response_model=TeamTreeOut)
async def get_team_tree(
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> TeamTreeOut:
    return await TeamService(session=session).get_tree(user)


@router.post(
    "/primary",
    response_model=PrimaryTeamCreatedOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_primary_team(
    payload: CreatePrimaryTeamIn,
    user: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> PrimaryTeamCreatedOut:
    try:
        team = await TeamService(session=session).create_primary(user, payload.name)
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return PrimaryTeamCreatedOut(id=team.id, name=team.name)


@router.patch("/primary/{primary_id}", response_model=PrimaryTeamCreatedOut)
async def update_primary_team_name(
    primary_id: uuid.UUID,
    payload: UpdateTeamNameIn,
    user: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> PrimaryTeamCreatedOut:
    try:
        team = await TeamService(session=session).update_primary_name(
            user, primary_id, payload.name
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return PrimaryTeamCreatedOut(id=team.id, name=team.name)


@router.delete("/primary/{primary_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_primary_team(
    primary_id: uuid.UUID,
    user: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    try:
        await TeamService(session=session).delete_primary(user, primary_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/secondary",
    response_model=SecondaryTeamCreatedOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_secondary_team(
    payload: CreateSecondaryTeamIn,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> SecondaryTeamCreatedOut:
    try:
        team = await TeamService(session=session).create_secondary(
            user, payload.primary_team_id, payload.name
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return SecondaryTeamCreatedOut(id=team.id, name=team.name, primary_team_id=team.primary_team_id)


@router.patch("/secondary/{secondary_id}", response_model=SecondaryTeamCreatedOut)
async def update_secondary_team_name(
    secondary_id: uuid.UUID,
    payload: UpdateTeamNameIn,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> SecondaryTeamCreatedOut:
    try:
        team = await TeamService(session=session).update_secondary_name(
            user, secondary_id, payload.name
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return SecondaryTeamCreatedOut(id=team.id, name=team.name, primary_team_id=team.primary_team_id)


@router.patch("/secondary/{secondary_id}/canvas", response_model=SecondaryCanvasOut)
async def update_secondary_team_canvas(
    secondary_id: uuid.UUID,
    payload: UpdateCanvasIn,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> SecondaryCanvasOut:
    try:
        team = await TeamService(session=session, settings=settings).set_secondary_canvas(
            user, secondary_id, payload.enabled
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return SecondaryCanvasOut(id=team.id, canvas_enabled=team.canvas_enabled)


@router.delete("/secondary/{secondary_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_secondary_team(
    secondary_id: uuid.UUID,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    try:
        await TeamService(session=session).delete_secondary(user, secondary_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/unassigned-users", response_model=UnassignedUsersOut)
async def list_unassigned_users(
    search: str | None = Query(default=None),
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> UnassignedUsersOut:
    rows = await TeamService(session=session).list_unassigned(search)
    return UnassignedUsersOut(
        items=[
            UnassignedUserOut(
                id=u.id,
                name=resolve_display_name(u.name, u.en_name),
                initials=u.initials,
                email=u.email,
                avatar_url=u.avatar_url,
            )
            for u in rows
        ]
    )


@router.post("/secondary/{secondary_id}/members", response_model=BulkAddMembersOut)
async def bulk_add_members(
    secondary_id: uuid.UUID,
    payload: BulkAddMembersIn,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> BulkAddMembersOut:
    try:
        assigned, skipped = await TeamService(session=session).bulk_add(
            user, secondary_id, payload.user_ids
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return BulkAddMembersOut(assigned=assigned, skipped=skipped)


@router.delete("/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    user_id: uuid.UUID,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    try:
        await TeamService(session=session).remove_member(user, user_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
