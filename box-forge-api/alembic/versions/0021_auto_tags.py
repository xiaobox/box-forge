"""auto tagging: assets 三列 + 词表/裁决台账两表。expand-only。

Revision ID: 0021_auto_tags
Revises: 0020_users_en_name
Create Date: 2026-09-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0021_auto_tags"
down_revision: str | Sequence[str] | None = "0020_users_en_name"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "assets",
        sa.Column("auto_tags", postgresql.ARRAY(sa.String(length=24)), nullable=True),
    )
    op.add_column(
        "assets",
        sa.Column("auto_tag_taxonomy_version", sa.Integer(), nullable=True),
    )
    op.add_column(
        "assets",
        sa.Column("auto_tag_suggested", postgresql.ARRAY(sa.String(length=32)), nullable=True),
    )
    op.create_index("ix_assets_auto_tags", "assets", ["auto_tags"], postgresql_using="gin")

    op.create_table(
        "auto_tag_taxonomy",
        sa.Column("word", sa.String(length=24), nullable=False),
        sa.Column("axis", sa.String(length=16), nullable=False),
        sa.Column("version_added", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=8), nullable=False),
        sa.Column("suggest_count", sa.Integer(), nullable=True),
        sa.Column("rationale", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("word"),
    )
    op.create_table(
        "auto_tag_word_decisions",
        sa.Column("word", sa.String(length=32), nullable=False),
        sa.Column("axis", sa.String(length=16), nullable=False),
        sa.Column("decision", sa.String(length=8), nullable=False),
        sa.Column("rationale", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("word"),
    )


def downgrade() -> None:
    op.drop_table("auto_tag_word_decisions")
    op.drop_table("auto_tag_taxonomy")
    op.drop_index("ix_assets_auto_tags", table_name="assets")
    op.drop_column("assets", "auto_tag_suggested")
    op.drop_column("assets", "auto_tag_taxonomy_version")
    op.drop_column("assets", "auto_tags")
