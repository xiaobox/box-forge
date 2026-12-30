"""SQLAlchemy 2.0 Declarative Base + 通用 mixin。"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)  # noqa: UP017


class Base(DeclarativeBase):
    """所有 ORM 模型的根。"""


class TimestampMixin:
    """统一的 created_at / updated_at 字段。"""

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )


def new_uuid() -> uuid.UUID:
    """显式包装 uuid4，方便测试 monkeypatch。"""
    return uuid.uuid4()
