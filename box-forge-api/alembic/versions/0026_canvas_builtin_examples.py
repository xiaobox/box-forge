"""画布内置示例：canvas_templates 加 builtin_key / builtin_order，created_by / last_edited_by
改可空，并以两条约束钉住普通模版与示例各自的形状。

Revision ID: 0026_canvas_builtin_examples
Revises: 0025_canvas_templates
Create Date: 2026-10-07

expand-only：加两个可空列、放宽两列非空、加一个部分唯一索引与两条检查约束。
示例行（builtin_key 非空）没有归属人、创建人、最后编辑人与源画布，必须有顺序；
普通模版（builtin_key 为空）仍必须有创建人与最后编辑人。滚动期旧副本不写 builtin_key，
写入的普通模版都带创建人，满足新约束。
两条约束在几十 / 几百行的表上直接校验（有意不用 NOT VALID 分步）；画布还没上过生产，
0024–0026 会在首次随平台发版时一起迁移。
downgrade 真实可用（tests/test_alembic_migrations.py 往返守护）：删掉示例行、把画布上指向
示例的来源置空，再恢复两列非空；对象存储里的示例文件不在迁移里删，交每日孤儿清理。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0026_canvas_builtin_examples"
down_revision: str | Sequence[str] | None = "0025_canvas_templates"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 锁等待上限（同 0025）：ALTER canvas_templates 要排他锁，有长事务占着时不无限排队，
    # 拿不到锁就让迁移失败，由 remote-deploy 中止发版，换个时间重跑
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("canvas_templates", sa.Column("builtin_key", sa.String(length=64), nullable=True))
    op.add_column("canvas_templates", sa.Column("builtin_order", sa.Integer(), nullable=True))
    op.alter_column("canvas_templates", "created_by", existing_type=sa.Uuid(), nullable=True)
    op.alter_column("canvas_templates", "last_edited_by", existing_type=sa.Uuid(), nullable=True)
    op.create_index(
        "uq_canvas_templates_builtin_key",
        "canvas_templates",
        ["builtin_key"],
        unique=True,
        postgresql_where=sa.text("builtin_key IS NOT NULL"),
    )
    op.create_check_constraint(
        "ck_canvas_templates_editors",
        "canvas_templates",
        "builtin_key IS NOT NULL OR (created_by IS NOT NULL AND last_edited_by IS NOT NULL)",
    )
    op.create_check_constraint(
        "ck_canvas_templates_builtin_shape",
        "canvas_templates",
        "builtin_key IS NULL OR (owner_user_id IS NULL AND source_canvas_id IS NULL "
        "AND builtin_order IS NOT NULL)",
    )
    op.execute("SET LOCAL lock_timeout = DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    # 外键本身是 ON DELETE SET NULL，这条 UPDATE 是双保险
    op.execute(
        "UPDATE canvases SET source_template_id = NULL WHERE source_template_id IN "
        "(SELECT id FROM canvas_templates WHERE builtin_key IS NOT NULL)"
    )
    # 示例行没有创建人，不删就恢复不了非空
    op.execute("DELETE FROM canvas_templates WHERE builtin_key IS NOT NULL")
    op.drop_constraint("ck_canvas_templates_builtin_shape", "canvas_templates", type_="check")
    op.drop_constraint("ck_canvas_templates_editors", "canvas_templates", type_="check")
    op.alter_column("canvas_templates", "last_edited_by", existing_type=sa.Uuid(), nullable=False)
    op.alter_column("canvas_templates", "created_by", existing_type=sa.Uuid(), nullable=False)
    op.drop_index("uq_canvas_templates_builtin_key", table_name="canvas_templates")
    op.drop_column("canvas_templates", "builtin_order")
    op.drop_column("canvas_templates", "builtin_key")
    op.execute("SET LOCAL lock_timeout = DEFAULT")
