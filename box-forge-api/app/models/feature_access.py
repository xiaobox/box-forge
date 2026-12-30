"""Positive feature grants for exactly one user or secondary team."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, _utcnow, new_uuid


class FeatureAccessGrant(Base, TimestampMixin):
    __tablename__ = "feature_access_grants"
    __table_args__ = (
        CheckConstraint(
            "(user_id IS NOT NULL) <> (secondary_team_id IS NOT NULL)",
            name="ck_feature_access_grants_one_subject",
        ),
        CheckConstraint("length(feature_key) > 0", name="ck_feature_access_grants_key_nonempty"),
        Index(
            "uq_feature_access_grants_user",
            "feature_key",
            "user_id",
            unique=True,
            postgresql_where=text("user_id IS NOT NULL"),
        ),
        Index(
            "uq_feature_access_grants_team",
            "feature_key",
            "secondary_team_id",
            unique=True,
            postgresql_where=text("secondary_team_id IS NOT NULL"),
        ),
        # Subject-first lookups serve batched facts across features and FK deletion.
        Index(
            "ix_feature_access_grants_user_id",
            "user_id",
            postgresql_where=text("user_id IS NOT NULL"),
        ),
        Index(
            "ix_feature_access_grants_team_id",
            "secondary_team_id",
            postgresql_where=text("secondary_team_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    feature_key: Mapped[str] = mapped_column(String(64), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE")
    )
    secondary_team_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("teams_secondary.id", ondelete="CASCADE")
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )
