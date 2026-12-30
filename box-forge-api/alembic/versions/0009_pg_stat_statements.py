"""启用 pg_stat_statements。托管数据库需要预先授予扩展权限。"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0009_pg_stat_statements"
down_revision: str | Sequence[str] | None = "0008_assets_unique_storage_key"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_stat_statements")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    op.execute("DROP EXTENSION IF EXISTS pg_stat_statements")
