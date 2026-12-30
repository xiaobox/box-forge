"""画布接口 schema（spec §5）。前端 features/canvas/types.ts 逐字镜像。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

# 一次写入最多的 op 数：200 个节点的画布一次删光（节点 + 连线 + 解绑）约 600–900 条，留足余量
MAX_CANVAS_OPS_PER_REQUEST = 2000
_CLIENT_OP_ID = r"^[A-Za-z0-9_-]{1,64}$"


class CanvasThumbNodeOut(BaseModel):
    x: float
    y: float
    w: float
    h: float
    group: Literal["input", "generate", "note"]


class CanvasThumbnailOut(BaseModel):
    nodes: list[CanvasThumbNodeOut]
    edges: list[tuple[int, int]]


class CanvasListItemOut(BaseModel):
    id: uuid.UUID
    title: str
    pinned: bool
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    project_color: str | None = None
    project_icon_url: str | None = None
    created_at: datetime
    updated_at: datetime
    thumbnail: CanvasThumbnailOut | None = None


class CanvasListOut(BaseModel):
    items: list[CanvasListItemOut]
    next_cursor: str | None = None


class CanvasOwnerOut(BaseModel):
    id: uuid.UUID
    name: str


class CanvasOut(CanvasListItemOut):
    seq: int
    schema_version: int
    snapshot: dict[str, Any]
    owner: CanvasOwnerOut
    readonly: bool
    max_nodes: int


class CanvasCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # 服务端去首尾空格后按 1–60 字校验；max_length 只防超大请求体
    title: str | None = Field(None, max_length=200)
    project_id: uuid.UUID | None = None


class CanvasPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(None, max_length=200)
    pinned: bool | None = None
    project_id: uuid.UUID | None = None


class CanvasOpIn(BaseModel):
    """一条画布写入。if_match 只有写了才生效，dump 时用 exclude_unset。"""

    model_config = ConfigDict(extra="forbid")

    op: Literal["add", "set", "del"]
    path: list[str | int] = Field(..., min_length=2, max_length=16)
    value: Any = None
    if_match: Any = None


class CanvasOpsIn(BaseModel):
    # 仅供参考：写入时手上的画布 seq。服务端不按它拒写，按到达顺序落库
    base_seq: int = Field(..., ge=0)
    client_op_id: str = Field(..., pattern=_CLIENT_OP_ID)
    origin: Literal["user"] = "user"
    ops: list[CanvasOpIn] = Field(..., min_length=1, max_length=MAX_CANVAS_OPS_PER_REQUEST)


class CanvasRejectionOut(BaseModel):
    index: int
    reason: str


class CanvasOpsOut(BaseModel):
    seq: int
    applied: list[dict[str, Any]]
    rejected: list[CanvasRejectionOut]
    duplicate: bool


CanvasMedia = Literal["image", "video", "audio", "text"]
LibraryTab = Literal["image", "video", "digital_human", "audio", "text"]


class CanvasAssetPreviewsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # 按这张画布的归属人查素材：管理员只读查看别人的画布时也能看到素材（B9）
    canvas_id: uuid.UUID
    asset_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=200)


class CanvasAssetPreviewOut(BaseModel):
    asset_id: uuid.UUID
    available: bool
    media: CanvasMedia | None = None
    mime_type: str | None = None
    width: int | None = None
    height: int | None = None
    duration_seconds: float | None = None
    card_url: str | None = None
    thumb_url: str | None = None
    media_url: str | None = None
    name: str | None = None
    text_excerpt: str | None = None
    # 生成的作品所属的生成记录（画布里打开完整预览时取提示词、模型、参数）；上传的素材为空
    generation_id: uuid.UUID | None = None


class CanvasAssetPreviewsOut(BaseModel):
    items: list[CanvasAssetPreviewOut]


class CanvasLibraryItemOut(BaseModel):
    asset_id: uuid.UUID
    media: CanvasMedia
    from_kind: str
    width: int | None = None
    height: int | None = None
    duration_seconds: float | None = None
    preview_url: str | None = None
    media_url: str | None = None
    text_excerpt: str | None = None
    prompt: str
    model_id: str
    created_at: datetime


class CanvasLibraryPageOut(BaseModel):
    items: list[CanvasLibraryItemOut]
    next_cursor: str | None = None
