"""create team_model_policies: 二级团队模型权限策略

Revision ID: 0016_team_model_policies
Revises: 0015_org_attribution
Create Date: 2026-06-15

F7。每个二级团队最多一行（secondary_team_id 唯一）。expand-only：新增独立表，
滚动期旧副本不读它。团队删除时 CASCADE 清掉对应策略行。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0016_team_model_policies"
down_revision: str | Sequence[str] | None = "0015_org_attribution"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "team_model_policies",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("secondary_team_id", sa.Uuid(), nullable=False),
        sa.Column("default_new_models", postgresql.JSONB(), nullable=False),
        sa.Column("disabled_model_ids", postgresql.JSONB(), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["secondary_team_id"], ["teams_secondary.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("secondary_team_id"),
    )


def downgrade() -> None:
    op.drop_table("team_model_policies")
