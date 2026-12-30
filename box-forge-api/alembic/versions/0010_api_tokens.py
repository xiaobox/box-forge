"""add api_tokens table for CLI Personal Access Tokens

Revision ID: 0010_api_tokens
Revises: 0009_pg_stat_statements
Create Date: 2026-05-21

CLI 不能复用浏览器 JWT；PAT 是 user-scoped、可撤销、只存 hash 的长期令牌。
明文 token 由 service 层生成，DB 只存 SHA-256 hex hash（token_hash UNIQUE）。
token_prefix（前 8 字符）用于 UI 展示 / 日志定位，indexed 但不 unique（碰撞由 service 处理）。
scopes 存储授权范围列表，postgresql 用 JSONB，sqlite 用 JSON。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0010_api_tokens"
down_revision: str | Sequence[str] | None = "0009_pg_stat_statements"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create api_tokens table with indexes."""
    op.create_table(
        "api_tokens",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("token_prefix", sa.String(length=16), nullable=False),
        sa.Column("token_hash", sa.String(length=128), nullable=False),
        sa.Column(
            "scopes",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash", name="uq_api_tokens_token_hash"),
    )
    # composite index: list / revoke-all by owner, filter by revoked_at
    op.create_index(
        "ix_api_tokens_owner_revoked",
        "api_tokens",
        ["owner_user_id", "revoked_at"],
        unique=False,
    )
    # single-column index: prefix lookup for UI display / log correlation
    op.create_index(
        "ix_api_tokens_prefix",
        "api_tokens",
        ["token_prefix"],
        unique=False,
    )


def downgrade() -> None:
    """Drop api_tokens table and indexes."""
    op.drop_index("ix_api_tokens_prefix", table_name="api_tokens")
    op.drop_index("ix_api_tokens_owner_revoked", table_name="api_tokens")
    op.drop_table("api_tokens")
