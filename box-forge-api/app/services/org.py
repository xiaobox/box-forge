"""团队归属 / 角色不变式纯函数。F5 用户管理、F6 团队管理复用（ADR-2/3）。

这里只改 User 对象的内存字段，调用方负责 commit；不写 DB、不查 DB。
"""

from __future__ import annotations

import uuid

from app.models import User


def apply_team_assignment(
    user: User, *, primary_team_id: uuid.UUID, secondary_team_id: uuid.UUID
) -> None:
    """把用户归入某二级团队，primary 同步对齐（不变式：二者父子一致）。

    团队管理员的管辖范围 = TA 自己所在的一级团队（单一真源）——换组时 managed
    随 primary 一起走，避免「归属 B 团队却管辖 A 团队」的不可理解状态。
    """
    user.primary_team_id = primary_team_id
    user.secondary_team_id = secondary_team_id
    if user.role == "team_admin":
        user.managed_primary_team_id = primary_team_id


def clear_team_assignment(user: User) -> None:
    """移除团队归属 -> 无团队；不改 role，不改 managed_primary（ADR-3）。"""
    user.primary_team_id = None
    user.secondary_team_id = None


def validate_role_invariants(user: User) -> None:
    """team_admin 必有 managed_primary；其它角色必须为空。违反抛 ValueError。"""
    if user.role == "team_admin" and user.managed_primary_team_id is None:
        raise ValueError("team_admin must have managed_primary_team_id")
    if user.role != "team_admin" and user.managed_primary_team_id is not None:
        raise ValueError(f"role={user.role} must not have managed_primary_team_id")
