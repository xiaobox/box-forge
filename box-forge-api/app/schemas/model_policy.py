"""二级团队模型权限策略的 API schema（F7）。"""

from __future__ import annotations

from pydantic import BaseModel, Field


class ModelPolicyOut(BaseModel):
    secondary_team_id: str
    default_new_models: dict[str, bool] = Field(default_factory=dict)
    disabled_model_ids: list[str] = Field(default_factory=list)


class ModelPolicyUpdate(BaseModel):
    default_new_models: dict[str, bool] = Field(default_factory=dict)
    disabled_model_ids: list[str] = Field(default_factory=list)


class PolicyTreeModel(BaseModel):
    model_id: str
    display_name: str
    vendor: str
    capability: str
    available: bool


class PolicyTreeOut(BaseModel):
    secondary_team_id: str
    default_new_models: dict[str, bool] = Field(default_factory=dict)
    # 全 list_enabled 模型 + 当前可用态，供前端三级树渲染
    models: list[PolicyTreeModel] = Field(default_factory=list)
