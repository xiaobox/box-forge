"""Personal Access Token ORM。对齐 CLI PAT 设计 §4.2 api_tokens 表。

CLI 无法复用浏览器 JWT；PAT 是 user-scoped、可撤销、只存 hash 的长期令牌。
明文 token 由 service 层生成后一次性返回，DB 只存 HMAC-SHA256(key=settings.jwt_secret) hex digest。
"""

from __future__ import annotations

import uuid
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy import DateTime, ForeignKey, String, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, _utcnow, new_uuid


class ApiToken(Base, TimestampMixin):
    __tablename__ = "api_tokens"
    __table_args__ = (
        # composite: lookup revoked tokens by owner（list / revoke all）
        sa.Index("ix_api_tokens_owner_revoked", "owner_user_id", "revoked_at"),
        # prefix lookup for UI display / log identification
        sa.Index("ix_api_tokens_prefix", "token_prefix"),
        sa.UniqueConstraint("token_hash", name="uq_api_tokens_token_hash"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)

    owner_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False
    )

    # 用户可见的 token 名称（如「我的 CLI」）
    name: Mapped[str] = mapped_column(String(128), nullable=False)

    # 明文 token 前 10-12 字符(URL-safe)，用于 UI 展示 / 日志辅助定位（不唯一：理论碰撞可能）
    token_prefix: Mapped[str] = mapped_column(String(16), nullable=False)

    # HMAC-SHA256(key=settings.jwt_secret) hex digest，唯一，认证时 hash 后比对
    token_hash: Mapped[str] = mapped_column(String(128), nullable=False)

    # 授权范围，e.g. ["generation:write", "asset:read"]；空列表 = 全权限（由 service 层决策）
    scopes: Mapped[list[str]] = mapped_column(
        sa.JSON().with_variant(JSONB(astext_type=sa.Text()), "postgresql"),
        nullable=False,
        default=list,
    )

    # 过期时间，NULL = 永不过期
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # 最近一次成功认证时间，异步更新（非关键路径）
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # 撤销时间，NULL = 有效；非 NULL = 已撤销
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # created_at 由 TimestampMixin 提供
    # updated_at 显式声明，因 TimestampMixin 不含此字段
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        onupdate=_utcnow,
        nullable=False,
    )
