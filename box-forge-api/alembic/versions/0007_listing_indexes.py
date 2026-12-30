"""optimize user-listing indexes

Revision ID: 0007_optimize_user_listing_indexes
Revises: 0006_discover_pool_index
Create Date: 2026-05-11

① 新增 `(user_id, created_at DESC) WHERE deleted_at IS NULL` partial 索引：
   `list_generations` 是 Library 列表的热点查询（where user_id + deleted_at IS NULL，
   order by created_at desc）。当前 `(user_id, deleted_at)` 索引能命中 where 但
   `created_at desc` 需要二次 sort；大表（10k+ 行/user）时 sort 会变贵。
   partial 索引把 deleted_at IS NULL 折进索引条件，剩 `(user_id, created_at DESC)`
   两列正好匹配 where + order by → 直接走索引顺序扫 + limit，无 sort。

② 删 `ix_generations_user_id`：被 `(user_id, deleted_at)` leftmost-prefix 完全覆盖，
   无独立使用价值，维护成本 = 每次 INSERT 多一个 B-tree 写。

③ 删 `ix_assets_owner_user_id`：同理，被 `(owner_user_id, deleted_at)` 覆盖。

零行为变化；当前 < 200 行的 dev DB 上 planner 仍选 seq scan，索引无副作用；
大数据规模时 ① 让 Library 列表走索引顺序扫。
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0007_listing_indexes"
down_revision: str | Sequence[str] | None = "0006_discover_pool_index"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ① 新增 partial 索引覆盖 list_generations 的 where + order by
    op.create_index(
        "ix_generations_user_created_active",
        "generations",
        ["user_id", "created_at"],
        postgresql_where="deleted_at IS NULL",
        postgresql_ops={"created_at": "DESC"},
    )
    # ② 删被覆盖的窄索引
    op.drop_index("ix_generations_user_id", table_name="generations")
    # ③ 同上
    op.drop_index("ix_assets_owner_user_id", table_name="assets")


def downgrade() -> None:
    # 倒序回滚
    op.create_index("ix_assets_owner_user_id", "assets", ["owner_user_id"])
    op.create_index("ix_generations_user_id", "generations", ["user_id"])
    op.drop_index("ix_generations_user_created_active", table_name="generations")
