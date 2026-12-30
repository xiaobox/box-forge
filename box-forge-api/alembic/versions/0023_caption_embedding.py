"""M3: assets.caption + assets.embedding(pgvector) + HNSW 索引。expand-only。

Revision ID: 0023_caption_embedding
Revises: 0022_keywords_retire_axis
Create Date: 2026-09-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from pgvector.sqlalchemy import Vector

from alembic import op

revision: str = "0023_caption_embedding"
down_revision: str | Sequence[str] | None = "0022_keywords_retire_axis"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.add_column("assets", sa.Column("caption", sa.String(length=80), nullable=True))
    op.add_column("assets", sa.Column("embedding", Vector(1024), nullable=True))
    op.execute(
        "CREATE INDEX ix_assets_embedding_hnsw ON assets USING hnsw (embedding vector_cosine_ops)"
    )


def downgrade() -> None:
    op.drop_index("ix_assets_embedding_hnsw", table_name="assets")
    op.drop_column("assets", "embedding")
    op.drop_column("assets", "caption")
    # 不 DROP EXTENSION(生产由 root 管理,其它库/扩展可能依赖)
