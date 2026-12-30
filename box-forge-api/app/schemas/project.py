"""项目标签字典 Pydantic schema。对齐 接口约定 §3.2。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

ProjectStatus = Literal["active", "disabled"]
ProjectColor = Literal["ember", "spark", "success", "warning", "error", "iris"]


class ProjectOut(BaseModel):
    id: uuid.UUID
    name: str
    color: str | None
    status: ProjectStatus
    is_default: bool
    usage_count: int
    icon_url: str | None
    created_at: datetime
    updated_at: datetime


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    color: ProjectColor | None = None
    icon_storage_key: str | None = Field(default=None, max_length=512)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=64)
    color: ProjectColor | None = None
    status: ProjectStatus | None = None
    icon_storage_key: str | None = Field(default=None, max_length=512)


class ProjectIconUploadOut(BaseModel):
    icon_storage_key: str


class ActiveProjectOut(BaseModel):
    """F9 生成页 / F10 F11 F12 共享的项目只读视图（仅 active）。"""

    id: uuid.UUID
    name: str
    color: str | None
    icon_url: str | None
    status: ProjectStatus
    is_default: bool
