"""add users.en_name (飞书英文名)

Revision ID: 0020_users_en_name
Revises: 0019_project_default_backfill
Create Date: 2026-06-22

expand-only：加 users.en_name 列（nullable）。飞书 user_info 返回的 name 按登录者
自己的语言设置解析（中文 UI → 中文名、英文 UI → 英文名），导致显示名中英混杂；
en_name 是飞书的英文名字段，过去登录时被丢弃。存它让搜索能按中英双名命中。存量行
的 en_name 在各用户下次登录时自然回填，无需 backfill。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0020_users_en_name"
down_revision: str | Sequence[str] | None = "0019_project_default_backfill"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("en_name", sa.String(length=128), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "en_name")
