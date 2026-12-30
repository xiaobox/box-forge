"""认证服务：飞书 OAuth 完整流程 + dev-login 后门 + 用户查询。

构造时注入 session / settings / feishu，便于单测；不在 service 内部 import Settings。
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.infra.feishu import FeishuClient, FeishuUserInfo
from app.models import User
from app.settings import Settings


@dataclass
class LoginResult:
    access_token: str
    user: User


class AuthService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        feishu: FeishuClient | None,
    ) -> None:
        self._session = session
        self._settings = settings
        self._feishu = feishu

    async def login_with_feishu_code(self, code: str) -> LoginResult:
        if self._feishu is None:
            raise RuntimeError("feishu client not configured")
        token_set = await self._feishu.exchange_code(code)
        info = await self._feishu.fetch_user_info(token_set.access_token)
        self._assert_allowed_tenant(info)
        user = await self._upsert_user(info)
        token = self._sign(user)
        return LoginResult(access_token=token, user=user)

    async def dev_login(self, open_id: str, name: str, email: str | None) -> LoginResult:
        info = FeishuUserInfo(
            open_id=open_id,
            union_id=None,
            tenant_key=None,
            name=name,
            en_name=None,
            email=email,
            avatar_url=None,
        )
        user = await self._upsert_user(info)
        token = self._sign(user)
        return LoginResult(access_token=token, user=user)

    async def get_user_by_id(self, user_id: uuid.UUID) -> User | None:
        result = await self._session.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def _upsert_user(self, info: FeishuUserInfo) -> User:
        result = await self._session.execute(
            select(User).where(User.feishu_open_id == info.open_id)
        )
        user = result.scalar_one_or_none()
        is_whitelisted = info.open_id in self._settings.admin_open_ids_set
        now = datetime.now(UTC)

        if user is None:
            user = User(
                feishu_open_id=info.open_id,
                feishu_union_id=info.union_id,
                email=info.email,
                name=info.name,
                en_name=info.en_name,
                avatar_url=info.avatar_url,
                role="system_admin" if is_whitelisted else "member",
                status="active",
                last_login_at=now,
            )
            self._session.add(user)
        else:
            if not is_whitelisted and user.status != "active":
                raise PermissionError("账号已停用，如需恢复请联系管理员")
            user.feishu_union_id = info.union_id or user.feishu_union_id
            user.email = info.email or user.email
            user.name = info.name  # 飞书 user_info.name 即默认名（实测 52 用户全等默认名）
            # 飞书 en_name 为空时保留旧值（同 union_id/email/avatar）：有些用户英文名只在
            # i18n_name、OAuth 不回 en_name，靠离线脚本回填，登录不能把回填值清掉。
            user.en_name = info.en_name or user.en_name
            user.avatar_url = info.avatar_url or user.avatar_url
            # 破玻璃：白名单恒强制 system_admin；否则不动 DB role（管理中心是运行时真值）
            if is_whitelisted:
                user.role = "system_admin"
            user.last_login_at = now

        await self._session.commit()
        await self._session.refresh(user)
        return user

    def _assert_allowed_tenant(self, info: FeishuUserInfo) -> None:
        allowed_tenants = self._settings.feishu_allowed_tenant_keys_set
        if not allowed_tenants:
            return
        if info.tenant_key not in allowed_tenants:
            raise PermissionError("feishu tenant not allowed")

    def _sign(self, user: User) -> str:
        return create_access_token(
            subject=str(user.id),
            settings=self._settings,
            extra_claims={"role": user.role},
        )
