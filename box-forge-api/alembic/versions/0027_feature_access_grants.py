"""Feature grants and a frozen, one-way canvas compatibility bridge.

Revision ID: 0027_feature_access_grants
Revises: 0026_canvas_builtin_examples
Create Date: 2026-10-08
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.migrations.feature_access_bridge_v1 import (
    DROP_CANVAS_BRIDGE_SQL,
    INSTALL_CANVAS_BRIDGE_SQL,
)

revision: str = "0027_feature_access_grants"
down_revision: str | Sequence[str] | None = "0026_canvas_builtin_examples"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _lock_parents() -> None:
    # EXCLUSIVE blocks ROW SHARE before a setter can take a target row lock.
    # Timeout/deadlock must abort the entire Alembic transaction, never continue.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("LOCK TABLE users IN EXCLUSIVE MODE")
    op.execute("LOCK TABLE teams_secondary IN EXCLUSIVE MODE")


def upgrade() -> None:
    _lock_parents()
    op.create_table(
        "feature_access_grants",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("feature_key", sa.String(64), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("secondary_team_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["secondary_team_id"], ["teams_secondary.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
        sa.CheckConstraint(
            "(user_id IS NOT NULL) <> (secondary_team_id IS NOT NULL)",
            name="ck_feature_access_grants_one_subject",
        ),
        sa.CheckConstraint("length(feature_key) > 0", name="ck_feature_access_grants_key_nonempty"),
    )
    op.create_index(
        "uq_feature_access_grants_user",
        "feature_access_grants",
        ["feature_key", "user_id"],
        unique=True,
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )
    op.create_index(
        "uq_feature_access_grants_team",
        "feature_access_grants",
        ["feature_key", "secondary_team_id"],
        unique=True,
        postgresql_where=sa.text("secondary_team_id IS NOT NULL"),
    )
    op.create_index(
        "ix_feature_access_grants_user_id",
        "feature_access_grants",
        ["user_id"],
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )
    op.create_index(
        "ix_feature_access_grants_team_id",
        "feature_access_grants",
        ["secondary_team_id"],
        postgresql_where=sa.text("secondary_team_id IS NOT NULL"),
    )
    op.execute(
        "INSERT INTO feature_access_grants (id, feature_key, user_id, created_at, updated_at) "
        "SELECT gen_random_uuid(), 'canvas', id, now(), now() FROM users WHERE canvas_enabled"
    )
    op.execute(
        "INSERT INTO feature_access_grants (id, feature_key, secondary_team_id, created_at, "
        "updated_at) SELECT gen_random_uuid(), 'canvas', id, now(), now() FROM teams_secondary "
        "WHERE canvas_enabled"
    )
    for statement in INSTALL_CANVAS_BRIDGE_SQL:
        op.execute(statement)
    op.execute("SET LOCAL lock_timeout = DEFAULT")


def downgrade() -> None:
    _lock_parents()
    # Project presence AND absence before dropping the bridge/table. All parent
    # writes are blocked, and the bridge preserves each projected canvas value.
    op.execute(
        "UPDATE users SET canvas_enabled = EXISTS (SELECT 1 FROM feature_access_grants g WHERE "
        "g.feature_key = 'canvas' AND g.user_id = users.id)"
    )
    op.execute(
        "UPDATE teams_secondary SET canvas_enabled = EXISTS (SELECT 1 FROM "
        "feature_access_grants g WHERE g.feature_key = 'canvas' AND g.secondary_team_id = "
        "teams_secondary.id)"
    )
    for statement in DROP_CANVAS_BRIDGE_SQL:
        op.execute(statement)
    op.drop_table("feature_access_grants")
    op.execute("SET LOCAL lock_timeout = DEFAULT")
