"""M2: assets.keywords 列 + 主体轴退役。expand-only。

Revision ID: 0022_keywords_retire_axis
Revises: 0021_auto_tags
Create Date: 2026-09-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0022_keywords_retire_axis"
down_revision: str | Sequence[str] | None = "0021_auto_tags"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "assets", sa.Column("keywords", postgresql.ARRAY(sa.String(length=16)), nullable=True)
    )
    op.create_index("ix_assets_keywords", "assets", ["keywords"], postgresql_using="gin")
    # 主体轴退役:词表与裁决台账清掉该轴数据行(非 schema 收缩;滚动期旧代码读到 3 轴无害)
    op.execute("DELETE FROM auto_tag_taxonomy WHERE axis = '主体'")
    op.execute("DELETE FROM auto_tag_word_decisions WHERE axis = '主体'")


def downgrade() -> None:
    op.drop_index("ix_assets_keywords", table_name="assets")
    op.drop_column("assets", "keywords")
