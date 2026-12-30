"""auth IO schemas。"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.features.evaluation import FeatureUserFlags


class AuthConfigOut(BaseModel):
    feishu_enabled: bool
    dev_auth_enabled: bool


class FeishuLoginOut(BaseModel):
    authorize_url: str
    state: str


class FeishuCallbackIn(BaseModel):
    code: str = Field(..., min_length=1)
    state: str = Field(..., min_length=1)


class DevLoginIn(BaseModel):
    open_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=64)
    # email 用 str 而非 EmailStr：dev-login 常用 *.local 域名，email-validator
    # 会以「reserved name」拒绝。Phase 1 用 dev backdoor 时不强制 email 格式。
    email: str | None = Field(default=None, max_length=255)


class UserOut(BaseModel):
    id: uuid.UUID
    feishu_open_id: str
    name: str
    email: str | None
    avatar_url: str | None
    role: str
    status: str
    last_login_at: datetime | None
    primary_team_id: uuid.UUID | None
    secondary_team_id: uuid.UUID | None
    managed_primary_team_id: uuid.UUID | None
    primary_team_name: str | None = None
    secondary_team_name: str | None = None
    # 画布入口是否对该用户开放（总开关 + 试点开关 + system_admin，spec §5.6）。
    # 按网页会话口径；画布接口不接受 PAT
    canvas_enabled: bool = False
    # 管理中心「画布模版」与管理员只读查看的入口：总开关开着且是团队管理员 / 系统管理员
    # （不看试点，E1）
    canvas_admin: bool = False
    feature_access: dict[str, FeatureUserFlags] = Field(default_factory=dict)

    model_config = {"from_attributes": True}


class LoginOut(BaseModel):
    access_token: str
    token_type: str = "Bearer"
    user: UserOut
