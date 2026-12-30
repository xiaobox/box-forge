"""assets unique storage_key for idempotent insert

Revision ID: 0008_assets_unique_storage_key
Revises: 0007_listing_indexes
Create Date: 2026-05-11

来自 worker 持久化原子性 spec §5.1。该约束是 INSERT ON CONFLICT DO NOTHING
幂等机制的基础（upload-first 后整 job retry 同 storage_key 二次 INSERT
被 skip）。

防御性 DELETE duplicates（如有）后加 UNIQUE constraint。
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0008_assets_unique_storage_key"
down_revision: str | Sequence[str] | None = "0007_listing_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 防御性：如有存量同 storage_key 重复 row（理论上不应有，但 dev/smoke
    # 期间可能因 worker retry 残留产生），保留优先级：
    #   1. deleted_at IS NULL（活跃行优先于软删行）
    #   2. id 最小（稳定、无关时序）
    # 删除其余重复行。
    op.execute(
        """
        DELETE FROM assets
        WHERE id IN (
            SELECT id FROM (
                SELECT id,
                       ROW_NUMBER() OVER (
                           PARTITION BY storage_key
                           ORDER BY (deleted_at IS NOT NULL), id
                       ) AS rn
                FROM assets
            ) ranked
            WHERE rn > 1
        )
        """
    )
    op.create_unique_constraint(
        "uq_assets_storage_key",
        "assets",
        ["storage_key"],
    )


def downgrade() -> None:
    op.drop_constraint("uq_assets_storage_key", "assets", type_="unique")
