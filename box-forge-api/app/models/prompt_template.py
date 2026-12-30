"""提示词风格库模板 ORM。对齐 接口约定 §3。

风格词库(public)/我的预设(private)；tags 用 Postgres text[]；硬删（无下游 FK 引用）。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import ARRAY, DateTime, ForeignKey, Index, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, _utcnow, new_uuid


class PromptTemplate(Base, TimestampMixin):
    __tablename__ = "prompt_templates"

    __table_args__ = (
        Index("ix_prompt_templates_visibility", "visibility"),
        Index("ix_prompt_templates_created_by", "created_by"),
        Index("ix_prompt_templates_project_id", "project_id"),
        Index("ix_prompt_templates_tags", "tags", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    title: Mapped[str] = mapped_column(String(80), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    negative_prompt: Mapped[str | None] = mapped_column(Text, nullable=True)
    # visibility: public | private
    visibility: Mapped[str] = mapped_column(String(16), nullable=False, default="private")
    tags: Mapped[list[str]] = mapped_column(ARRAY(String(20)), nullable=False, default=list)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )
