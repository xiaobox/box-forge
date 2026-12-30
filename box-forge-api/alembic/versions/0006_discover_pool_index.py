"""discover pool partial index

Revision ID: 0006_discover_pool_index
Revises: 0005_widen_external_id
Create Date: 2026-05-09

"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0006_discover_pool_index"
down_revision: str | Sequence[str] | None = "0005_widen_external_id"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_assets_discover_pool",
        "assets",
        ["id"],
        postgresql_where="deleted_at IS NULL "
        "AND source = 'generated' "
        "AND kind IN ('image', 'video')",
    )


def downgrade() -> None:
    op.drop_index("ix_assets_discover_pool", table_name="assets")
