"""管理中心 — 用户管理路由（F5）：GET 列表（Task 1）+ PATCH 改角色/改团队（Task 2）
+ PATCH 单独开通画布（第 4 批）。

仅 system_admin 可访问（require_system_admin）；member / team_admin → 403，未登录 → 401。
写端点错误映射：ValueError→409（业务规则）/ LookupError→404（user 或 team 不存在）。
"""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.eligibility import CANVAS_SWITCH_ADMIN_ONLY
from app.deps import get_current_user, get_db_session, get_settings_dep, require_system_admin
from app.models import User
from app.schemas.admin_user import (
    RoleUpdateIn,
    StatusUpdateIn,
    TeamChangeIn,
    TeamRef,
    UserAdminItem,
    UserCanvasIn,
    UserCanvasOut,
    UserListOut,
)
from app.services.user_service import UserAdminRow, UserService
from app.settings import Settings

router = APIRouter(prefix="/users", tags=["admin-users"])


def _to_item(row: UserAdminRow) -> UserAdminItem:
    return UserAdminItem(
        id=row.id,
        display_name=row.display_name,
        feishu_open_id=row.feishu_open_id,
        avatar_url=row.avatar_url,
        role=row.role,
        status=row.status,
        initials=row.initials,
        primary_team=(
            TeamRef(id=row.primary_team.id, name=row.primary_team.name)
            if row.primary_team is not None
            else None
        ),
        secondary_teams=[TeamRef(id=t.id, name=t.name) for t in row.secondary_teams],
        created_at=row.created_at,
        canvas_enabled=row.canvas_enabled,
    )


@router.get("", response_model=UserListOut)
async def list_users(
    q: str | None = Query(default=None, description="匹配 display_name / feishu_open_id"),
    role: Literal["system_admin", "team_admin", "member"] | None = Query(default=None),
    team_id: uuid.UUID | None = Query(default=None, description="主团队或副团队命中"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> UserListOut:
    result = await UserService(session=session).list_users(
        q=q,
        role=role,
        team_id=team_id,
        limit=limit,
        offset=offset,
    )
    return UserListOut(items=[_to_item(r) for r in result.items], total=result.total)


@router.patch("/{user_id}/role", response_model=UserAdminItem)
async def update_user_role(
    user_id: uuid.UUID,
    payload: RoleUpdateIn,
    admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> UserAdminItem:
    try:
        row = await UserService(session=session).update_role(
            actor=admin,
            user_id=user_id,
            role=payload.role,
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _to_item(row)


@router.patch("/{user_id}/status", response_model=UserAdminItem)
async def update_user_status(
    user_id: uuid.UUID,
    payload: StatusUpdateIn,
    admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> UserAdminItem:
    try:
        row = await UserService(session=session).update_status(
            actor=admin,
            user_id=user_id,
            status=payload.status,
            admin_open_ids=settings.admin_open_ids_set,
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _to_item(row)


@router.patch("/{user_id}/team", response_model=UserAdminItem)
async def change_user_team(
    user_id: uuid.UUID,
    payload: TeamChangeIn,
    admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> UserAdminItem:
    try:
        row = await UserService(session=session).change_team(
            actor=admin,
            user_id=user_id,
            secondary_team_id=payload.secondary_team_id,
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _to_item(row)


async def _require_canvas_switcher(user: User = Depends(get_current_user)) -> User:
    """开通 / 关闭画布只有系统管理员：团队管理员给出与团队开关同一句说明，
    其余角色照用户管理的守卫。"""
    if user.role == "team_admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_SWITCH_ADMIN_ONLY)
    return await require_system_admin(user)


@router.patch("/{user_id}/canvas", response_model=UserCanvasOut)
async def update_user_canvas(
    user_id: uuid.UUID,
    payload: UserCanvasIn,
    admin: User = Depends(_require_canvas_switcher),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> UserCanvasOut:
    try:
        user = await UserService(session=session, settings=settings).set_canvas(
            actor=admin, user_id=user_id, enabled=payload.enabled
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    return UserCanvasOut(id=user.id, canvas_enabled=user.canvas_enabled)
