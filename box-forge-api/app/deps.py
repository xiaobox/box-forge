"""FastAPI 全局依赖：settings / db session / current user / 角色守卫。"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decode_access_token
from app.infra.object_storage import ObjectStorage
from app.models import TeamSecondary, User
from app.services.api_token_service import verify_token, verify_token_with_scopes
from app.services.auth_service import AuthService
from app.settings import Settings

bearer_scheme = HTTPBearer(auto_error=False)

# CLI 个人令牌（PAT）的明文前缀；网页会话是 JWT
PAT_PREFIX = "bf_"


def is_pat_credential(credentials: str) -> bool:
    """Bearer 凭证是不是 CLI 个人令牌（只看前缀，不校验）。"""
    return credentials.startswith(PAT_PREFIX)


@dataclass(frozen=True)
class AuthContext:
    user: User
    pat_scopes: frozenset[str] | None = None

    @property
    def is_pat(self) -> bool:
        return self.pat_scopes is not None


def get_settings_dep(request: Request) -> Settings:
    """优先取 app 启动时的 Settings 快照(每请求重建 = 每次 .env stat + 全字段校验,
    实测 1-3ms/次、全站每请求 1-2 份)。裸 app / 单测无快照时回退新建。"""
    snapshot = getattr(request.app.state, "settings", None)
    if snapshot is not None:
        return snapshot  # type: ignore[no-any-return]
    return Settings()


async def get_db_session(request: Request) -> AsyncIterator[AsyncSession]:
    factory = request.app.state.session_factory
    async with factory() as session:
        yield session


def get_object_storage(request: Request) -> ObjectStorage:
    return request.app.state.storage  # type: ignore[no-any-return]


async def _resolve_pat(plaintext: str, session: AsyncSession, settings: Settings) -> User:
    user = await verify_token(
        session,
        plaintext,
        jwt_secret=settings.jwt_secret.get_secret_value(),
    )
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="invalid token")
    return user


async def _resolve_pat_context(
    plaintext: str, session: AsyncSession, settings: Settings
) -> AuthContext:
    verified = await verify_token_with_scopes(
        session,
        plaintext,
        jwt_secret=settings.jwt_secret.get_secret_value(),
    )
    if verified is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="invalid token")
    return AuthContext(user=verified.user, pat_scopes=verified.scopes)


async def _resolve_jwt(token: str, session: AsyncSession, settings: Settings) -> User:
    try:
        claims = decode_access_token(token, settings)
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    try:
        user_id = uuid.UUID(claims["sub"])
    except (KeyError, ValueError) as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="invalid subject") from exc

    service = AuthService(session=session, settings=settings, feishu=None)
    user = await service.get_user_by_id(user_id)
    if user is None or user.status != "active":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="user not found or disabled")
    return user


async def _resolve_jwt_context(
    token: str, session: AsyncSession, settings: Settings
) -> AuthContext:
    return AuthContext(user=await _resolve_jwt(token, session, settings), pat_scopes=None)


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    return (await get_current_auth(creds=creds, session=session, settings=settings)).user


async def get_current_auth(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> AuthContext:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="missing bearer token")

    # spec §4.4: dispatch by token prefix; both paths return generic 401 on any failure (no probing)
    if is_pat_credential(creds.credentials):
        return await _resolve_pat_context(creds.credentials, session, settings)
    return await _resolve_jwt_context(creds.credentials, session, settings)


def require_scope(scope: str) -> Any:
    async def _dep(auth: AuthContext = Depends(get_current_auth)) -> User:
        if auth.is_pat and scope not in (auth.pat_scopes or frozenset()):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail=f"missing scope: {scope}")
        return auth.user

    return _dep


async def require_browser_user(auth: AuthContext = Depends(get_current_auth)) -> User:
    """JWT-only dependency for browser management surfaces not covered by PAT scopes."""
    if auth.is_pat:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="browser session required")
    return auth.user


async def require_system_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "system_admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="system admin only")
    return user


async def require_team_admin(user: User = Depends(get_current_user)) -> User:
    if user.role not in ("system_admin", "team_admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="team admin or above required")
    return user


def can_manage_primary_team(user: User, primary_team_id: uuid.UUID) -> bool:
    if user.role == "system_admin":
        return True
    if user.role == "team_admin":
        return user.managed_primary_team_id == primary_team_id
    return False


async def require_manage_secondary_team(
    secondary_team_id: uuid.UUID,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> TeamSecondary:
    """二级团队管理作用域守卫（F7 ADR-9 修订）。

    member 先被 require_team_admin 挡（403）；team_admin 只能操作自己管辖一级团队
    下属的二级团队（越权 403），system_admin 任意；目标二级团队不存在 → 404。
    """
    team = await session.get(TeamSecondary, secondary_team_id)
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="secondary team not found")
    if not can_manage_primary_team(user, team.primary_team_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="not in your managed team scope")
    return team


def get_redis_client(request: Request) -> Any:
    """共享 redis client（lifespan 建于 app.state._redis_client）；测试环境无 → None → 不缓存。"""
    return getattr(request.app.state, "_redis_client", None)


async def resolve_current_user_for_sse(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    """SSE 专用鉴权:用 short-lived session 解析 user 后立即关闭。

    为什么不复用 get_current_user:
      FastAPI 对 StreamingResponse 的 yield-dependency 清理会延后到流结束,
      意味着 Depends(get_db_session) 拿的 asyncpg 连接会被挂在 SSE 长连接
      生命周期内(分钟到小时)。client 断开时 uvicorn cancel ASGI task,
      连带 AsyncExitStack 在 `await connection.close()` 处被 cancel,
      asyncpg 来不及 graceful close → 连接漏 + GC warning 雪崩。

      在 endpoint 入口用 short-lived session 解析 user,出函数前 session
      已关闭,SSE 流本体的查询走自己的 session_factory(),零长持有。
    """
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="missing bearer token")

    factory = request.app.state.session_factory
    async with factory() as session:
        if is_pat_credential(creds.credentials):
            return await _resolve_pat(creds.credentials, session, settings)
        return await _resolve_jwt(creds.credentials, session, settings)
