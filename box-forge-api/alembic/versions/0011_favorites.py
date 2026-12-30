"""add favorites table for asset bookmarking

Revision ID: 0011_favorites
Revises: 0010_api_tokens
Create Date: 2026-06-01

收藏是跨用户多对多（一图被多人收藏），故独立关联表。
unique(user_id, asset_id) 幂等去重；(user_id, created_at) 收藏页翻页；
(asset_id) 被收藏次数聚合。asset_id FK ON DELETE CASCADE 防未来物删留孤儿。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0011_favorites"
down_revision: str | Sequence[str] | None = "0010_api_tokens"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "favorites",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["asset_id"], ["assets.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "asset_id", name="uq_favorites_user_asset"),
    )
    op.create_index("ix_favorites_user_created", "favorites", ["user_id", "created_at"])
    op.create_index("ix_favorites_asset", "favorites", ["asset_id"])


def downgrade() -> None:
    op.drop_index("ix_favorites_asset", table_name="favorites")
    op.drop_index("ix_favorites_user_created", table_name="favorites")
    op.drop_table("favorites")
