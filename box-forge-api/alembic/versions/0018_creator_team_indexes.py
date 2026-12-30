"""creator_primary_team_id indexes on assets + generations (F10 follow-up)

Revision ID: 0018_creator_team_indexes
Revises: 0017_prompt_templates
Create Date: 2026-06-16

expand-only：仅加索引，不改列。0015 给 project_id 建了 assets/generations 两表索引，
却漏了团队归因列。补齐 creator_primary_team_id：覆盖发现页团队筛选
（discover_service：assets.creator_primary_team_id IN (...)）与 F8 团队维度统计 scope
（usage_service：generations.creator_primary_team_id == ...）的 WHERE 过滤。
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0018_creator_team_indexes"
down_revision: str | Sequence[str] | None = "0017_prompt_templates"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_assets_creator_primary_team", "assets", ["creator_primary_team_id"])
    op.create_index(
        "ix_generations_creator_primary_team",
        "generations",
        ["creator_primary_team_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_generations_creator_primary_team", table_name="generations")
    op.drop_index("ix_assets_creator_primary_team", table_name="assets")
