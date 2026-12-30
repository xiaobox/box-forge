"""add collections table + favorites.collection_id

Revision ID: 0012_collections
Revises: 0011_favorites
Create Date: 2026-06-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0012_collections"
down_revision: str | Sequence[str] | None = "0011_favorites"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "collections",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.Column("is_default", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "name", name="uq_collections_user_name"),
    )
    op.create_index(
        "ix_collections_one_default",
        "collections",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )
    op.create_index("ix_collections_user_created", "collections", ["user_id", "created_at"])
    op.add_column("favorites", sa.Column("collection_id", sa.Uuid(), nullable=True))
    op.execute(
        "INSERT INTO collections (id, user_id, name, is_default, created_at) "
        "SELECT gen_random_uuid(), user_id, '默认收藏夹', true, now() "
        "FROM (SELECT DISTINCT user_id FROM favorites) u"
    )
    op.execute(
        "UPDATE favorites f SET collection_id = c.id "
        "FROM collections c WHERE c.user_id = f.user_id AND c.is_default"
    )
    op.alter_column("favorites", "collection_id", nullable=False)
    op.create_foreign_key(
        "fk_favorites_collection_id", "favorites", "collections", ["collection_id"], ["id"]
    )
    op.create_index("ix_favorites_collection", "favorites", ["collection_id"])


def downgrade() -> None:
    op.drop_index("ix_favorites_collection", table_name="favorites")
    op.drop_constraint("fk_favorites_collection_id", "favorites", type_="foreignkey")
    op.drop_column("favorites", "collection_id")
    op.drop_index("ix_collections_user_created", table_name="collections")
    op.drop_index("ix_collections_one_default", table_name="collections")
    op.drop_table("collections")
