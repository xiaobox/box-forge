"""画布路由的准入依赖（spec §5.6；第 4 批 spec T-7 / §11.1）。

- require_canvas_user：总开关 → 身份 → 只收网页会话 → 试点准入（写入、运行、发布、新建等）。
- require_canvas_reader：总开关 → 身份 → 只收网页会话 → 试点准入「或」管理员角色
  （只读查看、模版维护）；再由服务按对象判断（画布：归属人仍须过试点、非归属人
  can_view_readonly；模版：can_maintain_template）。

依赖按声明顺序求值：总开关排在身份之前，关闭时未登录也一律 404。
拒 CLI 令牌只有 refuse_cli_token 一处（文案 CANVAS_BROWSER_ONLY），REST 与事件流都经它。
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.eligibility import (
    ADMIN_ROLES,
    CANVAS_ADMIN_ONLY,
    CANVAS_BROWSER_ONLY,
    CANVAS_NOT_ENABLED,
    canvas_access_allowed,
)
from app.deps import (
    AuthContext,
    bearer_scheme,
    get_current_auth,
    get_db_session,
    get_settings_dep,
    is_pat_credential,
    resolve_current_user_for_sse,
)
from app.infra.db import short_session
from app.models import User
from app.settings import Settings


async def require_canvas_enabled(settings: Settings = Depends(get_settings_dep)) -> None:
    if not settings.canvas_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)


def refuse_cli_token(*, is_pat: bool) -> None:
    """画布只收网页会话：CLI 令牌一律 403「画布目前只能在网页里使用」。"""
    if is_pat:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_BROWSER_ONLY)


async def _ensure_browser_pilot(
    auth: AuthContext, session: AsyncSession, settings: Settings
) -> None:
    """只收网页会话（CLI 令牌 403）→ 试点准入（没开通 403），文案与画布接口一致。"""
    refuse_cli_token(is_pat=auth.is_pat)
    if not await canvas_access_allowed(session, auth.user, settings):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_NOT_ENABLED)


async def require_canvas_user(
    _on: None = Depends(require_canvas_enabled),
    auth: AuthContext = Depends(get_current_auth),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    await _ensure_browser_pilot(auth, session, settings)
    return auth.user


async def ensure_canvas_upload_allowed(
    auth: AuthContext, session: AsyncSession, settings: Settings
) -> None:
    """非画布路由上的画布用途（上传 purpose=canvas），与画布接口同口径：

    总开关关 404、拒 CLI 令牌、试点准入。
    """
    if not settings.canvas_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    await _ensure_browser_pilot(auth, session, settings)


async def _canvas_user_for_sse(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    """事件流链路的身份：CLI 令牌先按画布口径 403（不去解析它），网页会话短 session 解析。"""
    if creds is not None:
        refuse_cli_token(is_pat=is_pat_credential(creds.credentials))
    return await resolve_current_user_for_sse(request, creds, settings)


async def require_canvas_user_for_sse(
    request: Request,
    _on: None = Depends(require_canvas_enabled),
    user: User = Depends(_canvas_user_for_sse),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    allowed = await short_session(
        request.app.state.session_factory,
        lambda s: canvas_access_allowed(s, user, settings),
    )
    if not allowed:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_NOT_ENABLED)
    return user


@dataclass(frozen=True)
class CanvasReader:
    """只读查看与模版维护的准入结果：pilot = 是否过了试点准入（canvas_access_allowed）。"""

    user: User
    pilot: bool


def _reader_or_403(user: User, pilot: bool) -> CanvasReader:
    if not pilot and user.role not in ADMIN_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_NOT_ENABLED)
    return CanvasReader(user=user, pilot=pilot)


async def require_canvas_reader(
    _on: None = Depends(require_canvas_enabled),
    auth: AuthContext = Depends(get_current_auth),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasReader:
    """只看总开关与管理权限、不过试点准入的那一层（spec 用户答复 1 / E1）；
    试点准入照样算出来交给服务。"""
    refuse_cli_token(is_pat=auth.is_pat)
    return _reader_or_403(auth.user, await canvas_access_allowed(session, auth.user, settings))


async def require_canvas_reader_for_sse(
    request: Request,
    _on: None = Depends(require_canvas_enabled),
    user: User = Depends(_canvas_user_for_sse),
    settings: Settings = Depends(get_settings_dep),
) -> CanvasReader:
    pilot: bool = await short_session(
        request.app.state.session_factory,
        lambda s: canvas_access_allowed(s, user, settings),
    )
    return _reader_or_403(user, pilot)


async def require_canvas_admin(
    reader: CanvasReader = Depends(require_canvas_reader),
) -> CanvasReader:
    """管理中心的画布接口（模版列表、成员画布）：再要求是团队管理员或系统管理员。"""
    if reader.user.role not in ADMIN_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=CANVAS_ADMIN_ONLY)
    return reader
