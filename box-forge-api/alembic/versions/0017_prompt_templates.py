"""create prompt_templates: 提示词风格库模板

Revision ID: 0017_prompt_templates
Revises: 0016_team_model_policies
Create Date: 2026-06-15

F12。expand-only：新增独立表，滚动期旧副本不读它。项目删除时 project_id 置 NULL，
用户删除时级联删模板。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0017_prompt_templates"
down_revision: str | Sequence[str] | None = "0016_team_model_policies"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "prompt_templates",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=80), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("negative_prompt", sa.Text(), nullable=True),
        sa.Column("visibility", sa.String(length=16), nullable=False),
        sa.Column("tags", postgresql.ARRAY(sa.String(length=20)), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_prompt_templates_visibility", "prompt_templates", ["visibility"])
    op.create_index("ix_prompt_templates_created_by", "prompt_templates", ["created_by"])
    op.create_index("ix_prompt_templates_project_id", "prompt_templates", ["project_id"])
    op.create_index(
        "ix_prompt_templates_tags", "prompt_templates", ["tags"], postgresql_using="gin"
    )


def downgrade() -> None:
    op.drop_index("ix_prompt_templates_tags", table_name="prompt_templates")
    op.drop_index("ix_prompt_templates_project_id", table_name="prompt_templates")
    op.drop_index("ix_prompt_templates_created_by", table_name="prompt_templates")
    op.drop_index("ix_prompt_templates_visibility", table_name="prompt_templates")
    op.drop_table("prompt_templates")
