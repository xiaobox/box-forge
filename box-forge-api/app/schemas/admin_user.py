"""管理中心 — 用户管理 Pydantic schema（F5）。

对齐 org-foundation spec §4.1 响应契约。团队模型 ADR-2：用户至多一个二级团队，
故 secondary_teams 在响应中是 0/1 元素的列表（保留列表形态以兼容前端契约）。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class TeamRef(BaseModel):
    id: uuid.UUID
    name: str


class UserAdminItem(BaseModel):
    id: uuid.UUID
    display_name: str
    feishu_open_id: str
    avatar_url: str | None
    role: str
    status: Literal["active", "disabled"]
    initials: str | None
    primary_team: TeamRef | None
    secondary_teams: list[TeamRef]
    created_at: datetime
    canvas_enabled: bool = False


class UserListOut(BaseModel):
    items: list[UserAdminItem]
    total: int


class RoleUpdateIn(BaseModel):
    # 团队管理员的管辖范围 = TA 所在的一级团队（后端自动取），不在此单独指定。
    role: Literal["system_admin", "team_admin", "member"]


class TeamChangeIn(BaseModel):
    secondary_team_id: uuid.UUID | None


class StatusUpdateIn(BaseModel):
    status: Literal["active", "disabled"]


class UserCanvasIn(BaseModel):
    """给单个成员开通 / 关闭画布（第 4 批，计划 C47）。"""

    model_config = ConfigDict(extra="forbid")

    enabled: bool


class UserCanvasOut(BaseModel):
    id: uuid.UUID
    canvas_enabled: bool
