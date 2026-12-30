"""画布模版：canvas_templates / canvas_template_assets + canvases.source_template_id 外键
+ users.canvas_enabled（成员单独开通画布）。

Revision ID: 0025_canvas_templates
Revises: 0024_canvas_foundation
Create Date: 2026-10-06

expand-only：两张新表 + 给已有的可空列加外键（列在 0024 已建、当前全为空，加约束只短暂锁表）
+ 一个带 server_default 的布尔列。
滚动期旧副本不读新表。与 growth 分支的 0025_kit_items 是两条独立的链（第 4 批 spec §4）。
downgrade 真实可用（tests/test_alembic_migrations.py 往返守护），会把画布上的模版来源置空
（模版表随之删除，来源信息本就丢失）。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0025_canvas_templates"
down_revision: str | Sequence[str] | None = "0024_canvas_foundation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 锁等待上限：给 canvases 加外键、给 users 加列都要表锁。滚动发版时旧副本与 worker 仍在跑，
    # 若有长事务占着这两张表，ALTER 会一直排队，排在它后面的读写（每个请求的鉴权都读 users）
    # 也被一起挡住；拿不到锁就让迁移失败，由 remote-deploy 中止发版，换个时间重跑。
    # SET LOCAL 只在本事务内有效；alembic 一次运行共用一个事务，末尾恢复默认，不影响之后的迁移。
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "canvas_templates",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_user_id", sa.Uuid(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("last_edited_by", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=60), nullable=False),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("examples", postgresql.JSONB(), nullable=False),
        sa.Column("cover_asset_id", sa.Uuid(), nullable=True),
        sa.Column("cover_media", sa.String(length=8), nullable=True),
        sa.Column("node_count", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("source_canvas_id", sa.Uuid(), nullable=True),
        sa.Column("last_published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"]),
        sa.ForeignKeyConstraint(["last_edited_by"], ["users.id"]),
        sa.ForeignKeyConstraint(["source_canvas_id"], ["canvases.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_canvas_templates_list",
        "canvas_templates",
        ["updated_at"],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_canvas_templates_owner_list",
        "canvas_templates",
        ["owner_user_id", "updated_at"],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_canvas_templates_source_canvas",
        "canvas_templates",
        ["source_canvas_id", "last_published_at"],
    )
    op.create_table(
        "canvas_template_assets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("template_id", sa.Uuid(), nullable=False),
        sa.Column("media", sa.String(length=8), nullable=False),
        sa.Column("mime_type", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("duration_seconds", sa.Numeric(precision=10, scale=3), nullable=True),
        sa.Column("storage_key", sa.String(length=512), nullable=False),
        sa.Column("thumbnail_storage_key", sa.String(length=512), nullable=True),
        sa.Column("card_preview_storage_key", sa.String(length=512), nullable=True),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("text_excerpt", sa.Text(), nullable=True),
        sa.Column("source_asset_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["template_id"], ["canvas_templates.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("storage_key", name="uq_canvas_template_assets_storage_key"),
    )
    op.create_index("ix_canvas_template_assets_template", "canvas_template_assets", ["template_id"])
    op.create_index(
        "uq_canvas_template_assets_source",
        "canvas_template_assets",
        ["template_id", "source_asset_id"],
        unique=True,
        postgresql_where=sa.text("source_asset_id IS NOT NULL"),
    )
    op.create_foreign_key(
        "fk_canvases_source_template_id",
        "canvases",
        "canvas_templates",
        ["source_template_id"],
        ["id"],
        ondelete="SET NULL",
    )
    # 成员单独开通画布（计划 C47）：带默认值的布尔列，PG 11+ 加列不重写表。
    # 放最后一步：users 每个请求都要读，ADD COLUMN 的排他锁持有到事务提交，越晚拿越好
    op.add_column(
        "users",
        sa.Column("canvas_enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.execute("SET LOCAL lock_timeout = DEFAULT")


def downgrade() -> None:
    op.drop_column("users", "canvas_enabled")
    op.drop_constraint("fk_canvases_source_template_id", "canvases", type_="foreignkey")
    # DROP TABLE 不触发 ON DELETE SET NULL：先把已关联模版的画布置空，否则留下悬空 id，
    # 之后再升级重建外键会因违例失败（效果等同模版行被删时的 SET NULL）
    op.execute("UPDATE canvases SET source_template_id = NULL WHERE source_template_id IS NOT NULL")
    op.drop_index("uq_canvas_template_assets_source", table_name="canvas_template_assets")
    op.drop_index("ix_canvas_template_assets_template", table_name="canvas_template_assets")
    op.drop_table("canvas_template_assets")
    op.drop_index("ix_canvas_templates_source_canvas", table_name="canvas_templates")
    op.drop_index("ix_canvas_templates_owner_list", table_name="canvas_templates")
    op.drop_index("ix_canvas_templates_list", table_name="canvas_templates")
    op.drop_table("canvas_templates")
