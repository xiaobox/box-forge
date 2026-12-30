"""generation IO schemas。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.asset import AssetPreviewOut

# Matches DB String(16) column; 'partial' = some assets persisted, not all (spec §5.3).
GenerationStatus = Literal["queued", "running", "succeeded", "partial", "failed", "cancelled"]
GENERATION_PROMPT_TRANSPORT_MAX = 32_000


class GenerationCreate(BaseModel):
    kind: Literal[
        "text_to_image",
        "text_to_video",
        "image_to_video",
        "digital_human",
        "text_to_speech",
        "text_generation",
    ]
    model_id: str = Field(..., min_length=1, max_length=64)
    # digital_human 的 prompt 是「角色表现」,官方 Avatar API 标为可选。
    # 非数字人 prompt 必填由 GenerationService 按 kind 兜底校验。
    # 这里只是请求体的运输安全上限；真正可提交长度由 GenerationService 按模型
    # PromptPolicy 校验。32_000 对齐当前最大的 UCloud 实测硬合同（GPT Image）。
    prompt: str = Field(..., max_length=GENERATION_PROMPT_TRANSPORT_MAX)
    params: dict[str, Any] = Field(default_factory=dict)
    input_asset_ids: list[uuid.UUID] = Field(default_factory=list)
    project_id: uuid.UUID | None = None


class GenerationOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    kind: str
    model_id: str
    status: GenerationStatus
    prompt: str
    project_id: uuid.UUID | None = None
    params: dict[str, Any]
    input_asset_ids: list[Any]
    output_asset_ids: list[Any]
    output_assets: list[AssetPreviewOut] = Field(default_factory=list)
    # Best-effort escape hatch for provider results that exist upstream but could
    # not be copied into our object storage. These URLs are provider-signed and
    # short-lived; they are not library assets.
    temporary_output_urls: list[str] = Field(default_factory=list)
    error_code: str | None
    error_message: str | None
    queued_at: datetime | None
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime
    # 画布作品：来自哪一次节点运行（前端据此把失败 / 在途跳到画布，D8）；非画布作品为空
    canvas_node_run_id: uuid.UUID | None = None

    model_config = {"from_attributes": True}


class ProjectFacetOut(BaseModel):
    """当前用户「有作品的项目」一项（Library 项目筛选选项）。"""

    project_id: uuid.UUID
    name: str
    color: str | None = None
    icon_url: str | None = None
    count: int
