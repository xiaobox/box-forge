"""智能标签词表(运行时真源)与纳词裁决台账。spec 2026-09-01 §4.1/§4.2/§4.8。"""

from __future__ import annotations

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class AutoTagWord(Base, TimestampMixin):
    __tablename__ = "auto_tag_taxonomy"

    word: Mapped[str] = mapped_column(String(24), primary_key=True)
    axis: Mapped[str] = mapped_column(String(16), nullable=False)
    version_added: Mapped[int] = mapped_column(nullable=False)
    source: Mapped[str] = mapped_column(String(8), nullable=False)  # seed | auto
    suggest_count: Mapped[int | None] = mapped_column(nullable=True)
    rationale: Mapped[str | None] = mapped_column(String(512), nullable=True)


class AutoTagWordDecision(Base, TimestampMixin):
    """admit/reject 都记——已裁决词不重复送裁决(spec §4.8 #1)。decided_at=created_at。"""

    __tablename__ = "auto_tag_word_decisions"

    word: Mapped[str] = mapped_column(String(32), primary_key=True)
    axis: Mapped[str] = mapped_column(String(16), nullable=False)
    decision: Mapped[str] = mapped_column(String(8), nullable=False)  # admit | reject
    rationale: Mapped[str | None] = mapped_column(String(512), nullable=True)
