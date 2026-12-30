"""画布模型目录、运行、预检、状态投影的 schema（计划 C3 / C4 / C7）。

前端 features/canvas/types.ts 镜像。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

VideoModeLiteral = Literal["t2v", "first", "first_last", "reference", "edit"]
NODE_ID_PATTERN = r"^[A-Za-z0-9_-]{1,32}$"
DIGEST_PATTERN = r"^[0-9a-f]{64}$"


class CanvasTextModelOut(BaseModel):
    model_id: str
    name: str
    vision: bool
    video: bool
    default: bool


class CanvasImageSeriesOut(BaseModel):
    id: str
    name: str
    t2i: str | None
    edit: str | None
    max_images: int


class CanvasVideoModeOut(BaseModel):
    mode: VideoModeLiteral
    model_id: str
    min_images: int
    max_images: int
    tail_required: bool
    ref_video: bool


class CanvasVideoSeriesOut(BaseModel):
    id: str
    name: str
    modes: list[CanvasVideoModeOut]


class CanvasVoiceModelOut(BaseModel):
    model_id: str
    name: str


class CanvasModelCatalogOut(BaseModel):
    text: list[CanvasTextModelOut]
    image: list[CanvasImageSeriesOut]
    video: list[CanvasVideoSeriesOut]
    voice: list[CanvasVoiceModelOut]


class CanvasNodeRunLocationOut(BaseModel):
    canvas_id: uuid.UUID
    node_id: str


class CanvasProblemOut(BaseModel):
    node_id: str
    field: str
    code: str
    message: str
    detail: str | None = None
    subject: str | None = None


class CanvasRunCountsOut(BaseModel):
    text: int
    image: int
    video: int
    audio: int


class CanvasRunPreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: Literal["node", "all"]
    node_id: str | None = Field(None, pattern=NODE_ID_PATTERN)
    force: bool = False

    @model_validator(mode="after")
    def _scope_fields(self) -> Self:
        if self.scope == "node" and self.node_id is None:
            raise ValueError("缺少要运行的节点")
        if self.scope == "all" and self.node_id is not None:
            raise ValueError("运行全部不指定节点")
        if self.scope == "all" and self.force:
            raise ValueError("运行全部不支持强制重新生成")
        return self


# 与作品媒体（CanvasMedia、output_media）同一顺序：集合相同、顺序不同时 pydantic 复用先建的那份，
# 会把已有字段在接口文档里的枚举顺序改掉
RunCategory = Literal["image", "video", "audio", "text"]


class CanvasRunDecisionOut(BaseModel):
    """运行全部确认弹窗的明细（2026-10-05）：一个生成节点会调用模型还是沿用上次结果；调用的给原因。"""

    node_id: str
    name: str
    action: Literal["call", "reuse"]
    category: RunCategory | None = None
    reason: (
        Literal["never", "last_unfinished", "result_unavailable", "upstream", "changed"] | None
    ) = None


class CanvasRunPreviewOut(BaseModel):
    ok: bool
    problems: list[CanvasProblemOut]
    counts: CanvasRunCountsOut
    reuse: int
    preview_digest: str | None = None
    # 只有运行全部给（按计划顺序）；单个节点运行为空
    decisions: list[CanvasRunDecisionOut] = Field(default_factory=list)


class CanvasRunCreateIn(CanvasRunPreviewIn):
    preview_digest: str | None = Field(None, pattern=DIGEST_PATTERN)

    @model_validator(mode="after")
    def _digest(self) -> Self:
        if self.scope == "all" and self.preview_digest is None:
            raise ValueError("运行全部需要先确认调用次数")
        if self.scope == "node" and self.preview_digest is not None:
            raise ValueError("单个节点运行不需要确认调用次数")
        return self


class CanvasRunOut(BaseModel):
    id: uuid.UUID
    status: Literal["running", "stopping", "succeeded", "failed", "stopped"]
    trigger: Literal["all", "node", "retry", "copy"]
    target_node_id: str | None = None
    plan: list[str] = Field(default_factory=list)
    created_at: datetime
    finished_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class CanvasNodeErrorOut(BaseModel):
    code: str
    message: str


class CanvasNodeStateOut(BaseModel):
    status: Literal[
        "idle", "waiting", "running", "succeeded", "failed", "skipped", "stopped", "reused"
    ]
    node_run_id: uuid.UUID | None = None
    run_id: uuid.UUID | None = None
    attempt: int | None = None
    generation_id: uuid.UUID | None = None
    started_at: datetime | None = None
    output_asset_ids: list[uuid.UUID] = Field(default_factory=list)
    output_media: Literal["image", "video", "audio", "text"] | None = None
    error: CanvasNodeErrorOut | None = None
    stale: bool = False
    output_missing: bool = False
    model_issue: Literal["no_permission", "offline", "incompatible"] | None = None


class CanvasStateOut(BaseModel):
    active_run: CanvasRunOut | None
    nodes: dict[str, CanvasNodeStateOut]
