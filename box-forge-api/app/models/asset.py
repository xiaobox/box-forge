"""资产 ORM。对齐设计稿 §6.2 assets 表。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    JSON,
    BigInteger,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, new_uuid


class Asset(Base, TimestampMixin):
    __tablename__ = "assets"
    __table_args__ = (
        # 幂等 INSERT 基础：worker upload-first + ON CONFLICT DO NOTHING
        # 参考 接口约定 §2 ADR #2
        UniqueConstraint("storage_key", name="uq_assets_storage_key"),
        # FK constraint named by migration 0002_add_generations.py
        ForeignKeyConstraint(["generation_id"], ["generations.id"], name="fk_assets_generation_id"),
        # Composite index from migration 0004_asset_deleted_at.py
        Index("ix_assets_owner_deleted", "owner_user_id", "deleted_at"),
        # Partial index from migration 0006_discover_pool_index.py
        Index(
            "ix_assets_discover_pool",
            "id",
            postgresql_where=text(
                "deleted_at IS NULL AND source = 'generated' AND kind IN ('image', 'video')"
            ),
        ),
        Index("ix_assets_project", "project_id"),
        # 创作时冻结的团队快照（去规范化自 generation）。注意：发现页/收藏/我的作品
        # 的团队筛选与展示自 2026-06-18 改走创作者「当前团队」(users.primary_team_id, live)，
        # 不再读这两列；此索引保留兼容历史数据，当前读路径未用到。
        Index("ix_assets_creator_primary_team", "creator_primary_team_id"),
        Index("ix_assets_auto_tags", "auto_tags", postgresql_using="gin"),
        Index("ix_assets_keywords", "keywords", postgresql_using="gin"),
        # M3 语义搜索(2026-09-02 auto-tagging spec §5):VLM caption 的 embedding 向量,
        # HNSW + cosine 距离近邻检索。
        Index(
            "ix_assets_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    # 不加 index=True：被 ix_assets_owner_deleted 复合索引覆盖
    owner_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # image | video
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    width: Mapped[int | None] = mapped_column(nullable=True)
    height: Mapped[int | None] = mapped_column(nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Numeric(10, 3), nullable=True)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    thumbnail_storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    # 900px WebP 卡片高清预览(2026-06-09 卡片加载优化);NULL 时前端 fallback 到 thumb
    card_preview_storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    source: Mapped[str] = mapped_column(String(16), nullable=False)  # upload | generated
    generation_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    extra_metadata: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False, default=dict
    )
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("projects.id"), nullable=True
    )
    creator_secondary_team_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True
    )
    creator_primary_team_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True
    )
    # 智能标签(2026-09-01 auto-tagging spec §4.1):NULL=未打标;[]=打过无命中。
    auto_tags: Mapped[list[str] | None] = mapped_column(ARRAY(String(24)), nullable=True)
    auto_tag_taxonomy_version: Mapped[int | None] = mapped_column(nullable=True)
    # VLM 词表外新词建议("轴:词");仅供纳词聚合,永不进面向用户的 API 响应。
    auto_tag_suggested: Mapped[list[str] | None] = mapped_column(ARRAY(String(32)), nullable=True)
    # M2 内容关键词(spec 2026-09-02 §3):VLM 自由名词含上位词链,走搜索框,不进受控词表。
    keywords: Mapped[list[str] | None] = mapped_column(ARRAY(String(16)), nullable=True)
    # M3 语义搜索(spec 2026-09-02 §5):VLM 生成的一句话画面描述 + 其 embedding 向量。
    caption: Mapped[str | None] = mapped_column(String(80), nullable=True)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1024), nullable=True)
