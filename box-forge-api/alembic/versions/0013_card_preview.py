"""add assets.card_preview_storage_key

900px WebP 卡片高清预览派生层(2026-06-09 卡片加载优化)。单列 nullable,
新作品 worker 持久化时生成、存量 backfill 补齐;NULL 时前端 fallback 到 thumb。

Revision ID: 0013_card_preview
Revises: 0012_collections
Create Date: 2026-06-09
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0013_card_preview"
down_revision: str | Sequence[str] | None = "0012_collections"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "assets",
        sa.Column("card_preview_storage_key", sa.String(length=512), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("assets", "card_preview_storage_key")
