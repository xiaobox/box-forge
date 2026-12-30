"""团队管理（F6）IO schemas：团队层级树 + 各请求/响应。"""

from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field


class TeamMemberOut(BaseModel):
    id: uuid.UUID
    name: str
    initials: str | None
    # 副标识区分同名成员：前端优先显邮箱（可读），缺失回退飞书 open_id（恒有值）。
    email: str | None
    feishu_open_id: str
    role: str
    status: Literal["active", "disabled"]
    avatar_url: str | None
    secondary_team_id: uuid.UUID | None


class SecondaryTeamNode(BaseModel):
    id: uuid.UUID
    name: str
    color: str | None
    member_count: int
    members: list[TeamMemberOut]
    canvas_enabled: bool = False


class PrimaryTeamNode(BaseModel):
    id: uuid.UUID
    name: str
    color: str | None
    description: str | None
    can_manage: bool
    member_count: int
    secondary_teams: list[SecondaryTeamNode]


class TeamTreeOut(BaseModel):
    can_create_primary: bool
    primary_teams: list[PrimaryTeamNode]


class CreatePrimaryTeamIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)


class CreateSecondaryTeamIn(BaseModel):
    primary_team_id: uuid.UUID
    name: str = Field(min_length=1, max_length=64)


class UpdateTeamNameIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)


class UnassignedUserOut(BaseModel):
    id: uuid.UUID
    name: str
    initials: str | None
    email: str | None
    avatar_url: str | None


class UnassignedUsersOut(BaseModel):
    items: list[UnassignedUserOut]


class BulkAddMembersIn(BaseModel):
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)


class BulkAddMembersOut(BaseModel):
    assigned: list[uuid.UUID]
    skipped: list[uuid.UUID]


class UpdateCanvasIn(BaseModel):
    enabled: bool


class SecondaryCanvasOut(BaseModel):
    id: uuid.UUID
    canvas_enabled: bool
