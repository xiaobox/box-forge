"""asset deleted_at

Revision ID: 0004_asset_deleted_at
Revises: 0003_generation_deleted_at
Create Date: 2026-05-09 00:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004_asset_deleted_at"
down_revision: str | Sequence[str] | None = "0003_generation_deleted_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("assets", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_assets_deleted_at", "assets", ["deleted_at"])
    op.create_index("ix_assets_owner_deleted", "assets", ["owner_user_id", "deleted_at"])


def downgrade() -> None:
    op.drop_index("ix_assets_owner_deleted", table_name="assets")
    op.drop_index("ix_assets_deleted_at", table_name="assets")
    op.drop_column("assets", "deleted_at")
