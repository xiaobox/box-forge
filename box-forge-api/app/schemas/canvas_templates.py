"""画布模版接口 schema（第 4 批 spec §5–§8，计划 C33–C36）。

前端 features/canvas/types.ts 逐字镜像。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.canvas import CanvasAssetPreviewOut, CanvasMedia, CanvasThumbnailOut

TemplateModelIssue = Literal["no_permission", "offline", "incompatible"]
SkipReason = Literal["changed", "cannot_generate"]
TargetStatus = Literal["updatable", "deleted", "not_maintainable"]


# ---- 发布（C33）----


class TemplateSkippedResultOut(BaseModel):
    node_id: str
    name: str
    reason: SkipReason


class TemplatePublishTargetOut(BaseModel):
    template_id: uuid.UUID
    title: str
    version: int
    status: TargetStatus


class TemplatePublishPreviewOut(BaseModel):
    canvas_title: str
    node_count: int
    uploads: list[CanvasAssetPreviewOut]
    works: list[CanvasAssetPreviewOut]
    result_count: int
    skipped_results: list[TemplateSkippedResultOut]
    target: TemplatePublishTargetOut | None = None
    assets_digest: str
    can_publish_system: bool


class TemplatePublishIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["new", "update"]
    # 服务端去首尾空白后按 1–60 字校验；max_length 只防超大请求体
    title: str = Field(..., max_length=200)
    template_id: uuid.UUID | None = None
    template_version: int | None = Field(None, ge=1)
    assets_digest: str = Field(..., pattern=r"^[0-9a-f]{64}$")
    as_system: bool = False

    @model_validator(mode="after")
    def _update_needs_target(self) -> TemplatePublishIn:
        if self.mode == "update" and (self.template_id is None or self.template_version is None):
            raise ValueError("更新原模版要带上模版与版本")
        return self


class TemplatePublishOut(BaseModel):
    template_id: uuid.UUID
    version: int
    title: str
    created: bool


# ---- 模版库（C34）----


class CanvasTemplateOwnerOut(BaseModel):
    id: uuid.UUID
    name: str


class CanvasTemplateCoverOut(BaseModel):
    media: Literal["image", "video"]
    poster_url: str | None = None
    video_url: str | None = None
    duration_seconds: float | None = None


class CanvasTemplateListItemOut(BaseModel):
    id: uuid.UUID
    title: str
    is_system: bool
    is_example: bool
    owner: CanvasTemplateOwnerOut | None = None
    is_mine: bool
    can_maintain: bool
    source_canvas_id: uuid.UUID | None = None
    # 卡片「⋯」重命名直接带上（spec §8.2，2026-10-06 订正），不必先取详情
    version: int
    updated_at: datetime
    node_count: int
    cover: CanvasTemplateCoverOut | None = None
    thumbnail: CanvasThumbnailOut | None = None


class CanvasTemplateListOut(BaseModel):
    items: list[CanvasTemplateListItemOut]
    next_cursor: str | None = None


class CanvasTemplateExampleOut(BaseModel):
    asset_id: uuid.UUID
    media: CanvasMedia
    generated_at: datetime


class CanvasTemplateDetailOut(BaseModel):
    id: uuid.UUID
    title: str
    version: int
    is_system: bool
    is_example: bool
    owner: CanvasTemplateOwnerOut | None = None
    is_mine: bool
    can_maintain: bool
    source_canvas_id: uuid.UUID | None = None
    updated_at: datetime
    node_count: int
    snapshot: dict[str, Any]
    examples: dict[str, CanvasTemplateExampleOut]
    model_issues: dict[str, TemplateModelIssue]


class CanvasTemplateAssetPreviewsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    asset_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=200)


# ---- 新建与应用（C35）----


class CanvasTemplateInstantiateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., ge=1)
    title: str | None = Field(None, max_length=200)
    project_id: uuid.UUID | None = None


class CanvasTemplateApplyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template_id: uuid.UUID
    version: int = Field(..., ge=1)


class CanvasTemplateApplyOut(BaseModel):
    seq: int
    client_op_id: str
    ops: list[dict[str, Any]]
    source_template_id: uuid.UUID


# ---- 维护（C36）----


class CanvasTemplateRenameIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # 服务端去首尾空白后按 1–60 字校验；max_length 只防超大请求体
    title: str = Field(..., max_length=200)
    version: int = Field(..., ge=1)


class CanvasTemplateMetaOut(BaseModel):
    id: uuid.UUID
    title: str
    version: int
    updated_at: datetime


# ---- 编辑器保存（C41）----


class CanvasTemplateSaveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., ge=1)
    # 服务端去首尾空白后按 1–60 字校验；max_length 只防超大请求体
    title: str = Field(..., max_length=200)
    snapshot: dict[str, Any]
    # 显式移除的示例结果（节点 id，计划 D41）
    removed_examples: list[str] = Field(default_factory=list, max_length=200)


# ---- 管理中心（C42）----


class AdminTemplateOwnerOut(BaseModel):
    id: uuid.UUID
    name: str
    primary_team_label: str | None = None
    secondary_team_label: str | None = None


class AdminTemplateEditorOut(BaseModel):
    id: uuid.UUID
    name: str


class AdminCanvasTemplateItemOut(BaseModel):
    id: uuid.UUID
    title: str
    is_system: bool
    is_example: bool
    owner: AdminTemplateOwnerOut | None = None
    # 行内「重命名」直接带上，不必先取详情
    version: int
    updated_at: datetime
    last_editor: AdminTemplateEditorOut | None
    can_maintain: bool


class AdminCanvasTemplateListOut(BaseModel):
    items: list[AdminCanvasTemplateItemOut]
    next_cursor: str | None = None
