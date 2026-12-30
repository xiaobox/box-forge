"""auth 路由。"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_current_user, get_db_session, get_settings_dep
from app.infra.feishu import FeishuClient, FeishuConfig
from app.models import User
from app.schemas.auth import (
    AuthConfigOut,
    DevLoginIn,
    FeishuCallbackIn,
    FeishuLoginOut,
    LoginOut,
    UserOut,
)
from app.services.auth_service import AuthService
from app.services.user_profile import build_user_out
from app.settings import Settings

router = APIRouter(prefix="/auth", tags=["auth"])


def _make_feishu_client(settings: Settings) -> FeishuClient:
    return FeishuClient(
        FeishuConfig(
            app_id=settings.feishu_app_id,
            app_secret=settings.feishu_app_secret.get_secret_value(),
            redirect_uri=settings.feishu_redirect_uri,
        )
    )


@router.get("/config", response_model=AuthConfigOut)
async def get_auth_config(settings: Settings = Depends(get_settings_dep)) -> AuthConfigOut:
    return AuthConfigOut(
        feishu_enabled=settings.feishu_enabled,
        dev_auth_enabled=settings.dev_auth_enabled,
    )


@router.get("/feishu/login", response_model=FeishuLoginOut)
async def feishu_login(
    settings: Settings = Depends(get_settings_dep),
) -> FeishuLoginOut:
    if not settings.feishu_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="feishu not configured")
    state = str(uuid.uuid4())
    client = _make_feishu_client(settings)
    return FeishuLoginOut(authorize_url=client.build_authorize_url(state), state=state)


@router.post("/feishu/callback", response_model=LoginOut)
async def feishu_callback(
    payload: FeishuCallbackIn,
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> LoginOut:
    if not settings.feishu_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="feishu not configured")
    service = AuthService(session=session, settings=settings, feishu=_make_feishu_client(settings))
    try:
        result = await service.login_with_feishu_code(payload.code)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return LoginOut(
        access_token=result.access_token,
        user=await build_user_out(session, result.user, settings=settings),
    )


@router.post("/dev-login", response_model=LoginOut)
async def dev_login(
    payload: DevLoginIn,
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> LoginOut:
    if not settings.dev_auth_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    service = AuthService(session=session, settings=settings, feishu=None)
    try:
        result = await service.dev_login(
            open_id=payload.open_id, name=payload.name, email=payload.email
        )
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return LoginOut(
        access_token=result.access_token,
        user=await build_user_out(session, result.user, settings=settings),
    )


@router.get("/me", response_model=UserOut)
async def get_me(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> UserOut:
    return await build_user_out(session, user, settings=settings)
