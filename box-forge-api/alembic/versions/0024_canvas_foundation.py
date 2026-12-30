"""画布模块底座：canvases / canvas_ops / canvas_runs / canvas_node_runs
+ generations.canvas_node_run_id + teams_secondary.canvas_enabled。

Revision ID: 0024_canvas_foundation
Revises: 0023_caption_embedding
Create Date: 2026-09-28

expand-only：四张新表 + 两列（一列带 server_default 的布尔、一列可空外键）。滚动期旧副本不读它们。
与 growth 分支的 0024_growth_flow_canvas 是两条独立的链（spec §3）。
downgrade 真实可用（tests/test_alembic_migrations.py 降级往返守护）。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0024_canvas_foundation"
down_revision: str | Sequence[str] | None = "0023_caption_embedding"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "teams_secondary",
        sa.Column("canvas_enabled", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    op.create_table(
        "canvases",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=60), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=True),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source_template_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_canvases_owner_list",
        "canvases",
        ["owner_user_id", "pinned_at", "updated_at"],
        postgresql_where=sa.text("deleted_at IS NULL"),
        postgresql_ops={"pinned_at": "DESC NULLS LAST", "updated_at": "DESC"},
    )
    op.create_table(
        "canvas_ops",
        sa.Column("canvas_id", sa.Uuid(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("origin", sa.String(length=64), nullable=False),
        sa.Column("client_op_id", sa.String(length=64), nullable=False),
        sa.Column("ops", postgresql.JSONB(), nullable=False),
        sa.Column("result", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["canvas_id"], ["canvases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("canvas_id", "seq"),
        sa.UniqueConstraint("canvas_id", "client_op_id", name="uq_canvas_ops_client_op"),
    )
    op.create_table(
        "canvas_runs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("canvas_id", sa.Uuid(), nullable=False),
        sa.Column("owner_user_id", sa.Uuid(), nullable=False),
        sa.Column("trigger", sa.String(length=8), nullable=False),
        sa.Column("target_node_id", sa.String(length=32), nullable=True),
        sa.Column("doc_seq", sa.Integer(), nullable=False),
        sa.Column("doc_snapshot", postgresql.JSONB(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("plan", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["canvas_id"], ["canvases.id"]),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "uq_canvas_runs_active",
        "canvas_runs",
        ["canvas_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('running', 'stopping')"),
    )
    op.create_index("ix_canvas_runs_owner_status", "canvas_runs", ["owner_user_id", "status"])
    op.create_table(
        "canvas_node_runs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("run_id", sa.Uuid(), nullable=False),
        sa.Column("canvas_id", sa.Uuid(), nullable=False),
        sa.Column("node_id", sa.String(length=32), nullable=False),
        sa.Column("node_name", sa.String(length=64), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("input_fingerprint", sa.CHAR(length=64), nullable=True),
        sa.Column("resolved_request", postgresql.JSONB(), nullable=True),
        sa.Column("generation_id", sa.Uuid(), nullable=True),
        sa.Column("reused_from_id", sa.Uuid(), nullable=True),
        sa.Column("error_code", sa.String(length=32), nullable=True),
        sa.Column("error_message", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["run_id"], ["canvas_runs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["canvas_id"], ["canvases.id"]),
        sa.ForeignKeyConstraint(["generation_id"], ["generations.id"]),
        sa.ForeignKeyConstraint(["reused_from_id"], ["canvas_node_runs.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("run_id", "node_id", name="uq_canvas_node_runs_run_node"),
    )
    op.create_index(
        "ix_canvas_node_runs_canvas_node_created",
        "canvas_node_runs",
        ["canvas_id", "node_id", "created_at"],
        postgresql_ops={"created_at": "DESC"},
    )
    op.add_column("generations", sa.Column("canvas_node_run_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_generations_canvas_node_run_id",
        "generations",
        "canvas_node_runs",
        ["canvas_node_run_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "uq_generations_canvas_node_run",
        "generations",
        ["canvas_node_run_id"],
        unique=True,
        postgresql_where=sa.text("canvas_node_run_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_generations_canvas_node_run", table_name="generations")
    op.drop_constraint("fk_generations_canvas_node_run_id", "generations", type_="foreignkey")
    op.drop_column("generations", "canvas_node_run_id")
    op.drop_index("ix_canvas_node_runs_canvas_node_created", table_name="canvas_node_runs")
    op.drop_table("canvas_node_runs")
    op.drop_index("ix_canvas_runs_owner_status", table_name="canvas_runs")
    op.drop_index("uq_canvas_runs_active", table_name="canvas_runs")
    op.drop_table("canvas_runs")
    op.drop_table("canvas_ops")
    op.drop_index("ix_canvases_owner_list", table_name="canvases")
    op.drop_table("canvases")
    op.drop_column("teams_secondary", "canvas_enabled")
