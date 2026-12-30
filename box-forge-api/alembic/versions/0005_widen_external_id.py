"""widen generations.external_id to 512

Revision ID: 0005_widen_external_id
Revises: 0004_asset_deleted_at
Create Date: 2026-05-09 16:10:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005_widen_external_id"
down_revision: str | Sequence[str] | None = "0004_asset_deleted_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "generations",
        "external_id",
        existing_type=sa.String(length=128),
        type_=sa.String(length=512),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "generations",
        "external_id",
        existing_type=sa.String(length=512),
        type_=sa.String(length=128),
        existing_nullable=True,
    )
