"""extend users (team/role/initials) + generations/assets attribution; migrate admin role

Revision ID: 0015_org_attribution
Revises: 0014_org_tables
Create Date: 2026-06-15

expand-only：全部加列（nullable）+ 一次幂等 UPDATE 把 role 'admin'->'system_admin'。
团队快照列不加 FK（历史事实，团队删除后仍可读）。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015_org_attribution"
down_revision: str | Sequence[str] | None = "0014_org_tables"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # users
    op.add_column("users", sa.Column("primary_team_id", sa.Uuid(), nullable=True))
    op.add_column("users", sa.Column("secondary_team_id", sa.Uuid(), nullable=True))
    op.add_column("users", sa.Column("managed_primary_team_id", sa.Uuid(), nullable=True))
    op.add_column("users", sa.Column("initials", sa.String(length=16), nullable=True))
    op.create_foreign_key(
        "fk_users_primary_team", "users", "teams_primary", ["primary_team_id"], ["id"]
    )
    op.create_foreign_key(
        "fk_users_secondary_team", "users", "teams_secondary", ["secondary_team_id"], ["id"]
    )
    op.create_foreign_key(
        "fk_users_managed_primary_team",
        "users",
        "teams_primary",
        ["managed_primary_team_id"],
        ["id"],
    )

    # role 数据迁移（幂等）：白名单 admin -> system_admin；其余非 system_admin 归一为 member
    op.execute("UPDATE users SET role = 'system_admin' WHERE role = 'admin'")
    op.execute("UPDATE users SET role = 'member' WHERE role NOT IN ('system_admin', 'team_admin')")

    # generations
    op.add_column("generations", sa.Column("project_id", sa.Uuid(), nullable=True))
    op.add_column("generations", sa.Column("creator_secondary_team_id", sa.Uuid(), nullable=True))
    op.add_column("generations", sa.Column("creator_primary_team_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_generations_project", "generations", "projects", ["project_id"], ["id"]
    )
    op.create_index("ix_generations_project", "generations", ["project_id"])

    # assets
    op.add_column("assets", sa.Column("project_id", sa.Uuid(), nullable=True))
    op.add_column("assets", sa.Column("creator_secondary_team_id", sa.Uuid(), nullable=True))
    op.add_column("assets", sa.Column("creator_primary_team_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_assets_project", "assets", "projects", ["project_id"], ["id"])
    op.create_index("ix_assets_project", "assets", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_assets_project", table_name="assets")
    op.drop_constraint("fk_assets_project", "assets", type_="foreignkey")
    op.drop_column("assets", "creator_primary_team_id")
    op.drop_column("assets", "creator_secondary_team_id")
    op.drop_column("assets", "project_id")

    op.drop_index("ix_generations_project", table_name="generations")
    op.drop_constraint("fk_generations_project", "generations", type_="foreignkey")
    op.drop_column("generations", "creator_primary_team_id")
    op.drop_column("generations", "creator_secondary_team_id")
    op.drop_column("generations", "project_id")

    op.drop_constraint("fk_users_managed_primary_team", "users", type_="foreignkey")
    op.drop_constraint("fk_users_secondary_team", "users", type_="foreignkey")
    op.drop_constraint("fk_users_primary_team", "users", type_="foreignkey")
    op.drop_column("users", "initials")
    op.drop_column("users", "managed_primary_team_id")
    op.drop_column("users", "secondary_team_id")
    op.drop_column("users", "primary_team_id")
    # role 值不回滚（system_admin 是新值域；回退到 'admin' 无意义且有损）
