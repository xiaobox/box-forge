"""seed default project + add projects.is_default + backfill NULL project_id

Revision ID: 0019_project_default_backfill
Revises: 0018_creator_team_indexes
Create Date: 2026-06-17

expand-only（Release 1）：加 is_default 列（server_default false 兜住存量行）+ 部分
唯一索引 + seed 全局默认项目 + 把 generations/assets 的 NULL project_id 回填到默认
项目。project_id 列仍 nullable —— NOT NULL 收紧留 Release 2（0020），避免滚动期旧
副本写 NULL 撞约束。默认项目固定 UUID 与 app.services.project_service.DEFAULT_PROJECT_ID
逐字一致。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0019_project_default_backfill"
down_revision: str | Sequence[str] | None = "0018_creator_team_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 与 app.services.project_service.DEFAULT_PROJECT_ID（后续 Task 新增）逐字一致
_DEFAULT_PROJECT_ID = "3dca7e5f-dcc6-4431-8639-d16bdb710539"


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.create_index(
        "uq_projects_is_default",
        "projects",
        ["is_default"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )
    # seed 默认项目（幂等；绑定参数规避 S608）
    conn = op.get_bind()
    # 若已有用户手建的同名「默认项目」（不同 id），先改名让出名字，
    # 保证 canonical 默认项目始终用固定 UUID（与 app 常量一致）。
    # name_normalized 全局唯一，至多一行命中；用其 id 片段作后缀，避免二次撞名。
    conn.execute(
        sa.text(
            "UPDATE projects "
            "SET name = name || '（原 ' || left(id::text, 8) || '）', "
            "    name_normalized = name_normalized || '-' || left(id::text, 8) "
            "WHERE name_normalized = :norm AND id <> :id"
        ),
        {"norm": "默认项目", "id": _DEFAULT_PROJECT_ID},
    )
    conn.execute(
        sa.text(
            "INSERT INTO projects"
            " (id, name, name_normalized, color, status, is_default, created_at, updated_at)"
            " VALUES (:id, :name, :name_norm, :color, :status, :is_default, now(), now())"
            " ON CONFLICT (id) DO NOTHING"
        ),
        {
            "id": _DEFAULT_PROJECT_ID,
            "name": "默认项目",
            "name_norm": "默认项目",
            "color": "iris",
            "status": "active",
            "is_default": True,
        },
    )
    # 回填存量 NULL → 默认项目（绑定参数规避 S608）
    conn.execute(
        sa.text("UPDATE generations SET project_id = :pid WHERE project_id IS NULL"),
        {"pid": _DEFAULT_PROJECT_ID},
    )
    conn.execute(
        sa.text("UPDATE assets SET project_id = :pid WHERE project_id IS NULL"),
        {"pid": _DEFAULT_PROJECT_ID},
    )


def downgrade() -> None:
    # 数据回填不回滚（无法可靠还原哪些原为 NULL）；仅撤结构。seed 行留存无害。
    op.drop_index("uq_projects_is_default", table_name="projects")
    op.drop_column("projects", "is_default")
