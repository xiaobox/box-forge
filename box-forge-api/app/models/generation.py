"""Generation ORM。对齐设计稿 §6.2 generations 表。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    literal_column,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, new_uuid


class Generation(Base, TimestampMixin):
    __tablename__ = "generations"
    __table_args__ = (
        # Composite index from migration 0002_add_generations.py
        Index("ix_generations_status_queued_at", "status", "queued_at"),
        # Partial + DESC expression index from migration 0007_listing_indexes.py
        Index(
            "ix_generations_user_created_active",
            "user_id",
            literal_column("created_at DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # Composite index from migration 0003_generation_deleted_at.py
        Index("ix_generations_user_deleted", "user_id", "deleted_at"),
        Index("ix_generations_project", "project_id"),
        # F8 团队维度统计 scope WHERE creator_primary_team_id == ...（usage_service）。
        Index("ix_generations_creator_primary_team", "creator_primary_team_id"),
        # 画布：同一次节点运行永远只对应一次生成（spec §7.8）
        Index(
            "uq_generations_canvas_node_run",
            "canvas_node_run_id",
            unique=True,
            postgresql_where=text("canvas_node_run_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    # 不加 index=True：被 ix_generations_user_created_active partial 复合索引覆盖
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    model_id: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="queued", index=True)
    prompt: Mapped[str] = mapped_column(String, nullable=False)
    params: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False, default=dict
    )
    # input/output asset id 数组。PostgreSQL 使用 ARRAY(UUID)，测试与生产保持一致。
    input_asset_ids: Mapped[list[uuid.UUID]] = mapped_column(
        JSON().with_variant(ARRAY(Uuid(as_uuid=True)), "postgresql"),
        nullable=False,
        default=list,
    )
    output_asset_ids: Mapped[list[uuid.UUID]] = mapped_column(
        JSON().with_variant(ARRAY(Uuid(as_uuid=True)), "postgresql"),
        nullable=False,
        default=list,
    )
    external_id: Mapped[str | None] = mapped_column(String(512), nullable=True)
    provider_response: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    error_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    error_message: Mapped[str | None] = mapped_column(String(512), nullable=True)
    cost_credits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    queued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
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
    # 画布作品：非空即来自画布某次节点运行（spec §3.1 / K-7）。与 canvas_node_runs.generation_id
    # 互相引用成环，这一侧 use_alter 拆环；SET NULL 让测试按表倒序清数据时不被卡住。
    canvas_node_run_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(
            "canvas_node_runs.id",
            use_alter=True,
            name="fk_generations_canvas_node_run_id",
            ondelete="SET NULL",
        ),
        nullable=True,
    )
