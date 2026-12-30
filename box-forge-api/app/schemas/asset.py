"""asset IO schemas。"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class UploadUrlIn(BaseModel):
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = Field(..., min_length=1, max_length=64)
    size_bytes: int = Field(..., gt=0)
    # 默认 image 保旧 client 兼容。video/audio 走单独白名单 + 单独 size 上限。
    # client 传 kind=video/audio 才允许对应 MIME。
    kind: Literal["image", "video", "audio"] = "image"
    # 上游同为 image/audio 时，不同用例仍有不同限制。默认保旧 client 兼容。
    # canvas：画布上传节点，MIME 与大小沿用各 kind 规则，视频不套参考视频的 3–10 秒。
    purpose: Literal["default", "avatar_image", "avatar_audio", "canvas"] = "default"
    # 浏览器上传视频/音频前读到的 metadata；worker 对模型参考媒体做权威兜底校验。
    duration_seconds: float | None = Field(None, gt=0)
    # 浏览器上传图片前读到的 metadata；worker 用作模型输入尺寸/比例兜底校验。
    width: int | None = Field(None, gt=0)
    height: int | None = Field(None, gt=0)


class UploadUrlOut(BaseModel):
    asset_id: uuid.UUID
    upload_url: str
    storage_key: str
    expires_in: int


class AssetImageMetadataOut(BaseModel):
    width: int = Field(..., gt=0)
    height: int = Field(..., gt=0)
    mime_type: str
    size_bytes: int = Field(..., gt=0)
    preview_data_url: str | None = None


class AssetVideoMetadataOut(BaseModel):
    width: int = Field(..., gt=0)
    height: int = Field(..., gt=0)
    duration_seconds: float = Field(..., gt=0, allow_inf_nan=False)
    frame_rate: float = Field(..., gt=0, allow_inf_nan=False)


class AssetDownloadUrlOut(BaseModel):
    download_url: str
    thumbnail_url: str | None = None
    card_preview_url: str | None = None
    expires_in: int
    kind: Literal["image", "video", "audio", "text"]
    mime_type: str
    size_bytes: int
    width: int | None = None
    height: int | None = None
    # TTS 结果卡「时长 mm:ss」用；kind=video 参考视频也复用同一列，
    # 这里一律透传 asset.duration_seconds（无值时 None）。
    duration_seconds: float | None = None


class CanvasRefOut(BaseModel):
    """作品来源「来自画布」（spec §5.5）。

    作品级字段：AssetPreviewOut / FavoriteItem / DiscoverItem 同名同型。
    """

    canvas_id: uuid.UUID
    canvas_title: str
    node_id: str
    node_name: str
    is_own: bool
    openable: bool
    # 查看者不是归属人、但能只读查看（管理员，第 4 批 E8）：作品详情直跳 /admin/canvases/{id}?node=
    readonly_openable: bool = False
    unavailable_reason: Literal["no_access", "canvas_deleted", "node_deleted"] | None = None


class AssetPreviewOut(BaseModel):
    asset_id: uuid.UUID
    kind: Literal["image", "video", "audio", "text"]
    mime_type: str
    preview_url: str | None = None
    thumbnail_url: str | None = None
    card_preview_url: str | None = None
    favorite_count: int = 0
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    project_color: str | None = None
    creator_secondary_team_id: uuid.UUID | None = None
    project_icon_url: str | None = None
    # 一级团队归属（值为创作者当前团队 users.primary_team_id，live，2026-06-18 起；
    # 非冻结快照）。命名与 DiscoverItem 的 team_id 不同（这里沿用 creator_primary_team_id）——
    # 前端归属块只消费 team_name/team_color，id 字段名差异不影响渲染。
    creator_primary_team_id: uuid.UUID | None = None
    team_name: str | None = None
    team_color: str | None = None
    secondary_team_name: str | None = None
    secondary_team_color: str | None = None
    # 语音（text_to_speech）作品「时长 mm:ss」徽标用；其余 kind 恒为 None。
    duration_seconds: float | None = None
    # 智能标签（mirror DiscoverItem/FavoriteItem）。DB NULL（未打标）归一 []。
    auto_tags: list[str] = Field(default_factory=list)
    # M2 内容关键词（mirror DiscoverItem/FavoriteItem）。DB NULL 归一 []。
    keywords: list[str] = Field(default_factory=list)
    # M3 语义搜索（mirror DiscoverItem/FavoriteItem）。DB NULL 原样 None（标量文本，非列表）。
    caption: str | None = None
    # 文本作品（kind=text）卡片摘要与字数，取自 assets.extra_metadata；其余 kind 恒为 None。
    # 作品级字段：DiscoverItem / FavoriteItem 同名同步（恒为 None，文本不进发现页与收藏）。
    text_excerpt: str | None = None
    char_count: int | None = None
    # 作品来源：画布作品给出画布与节点，非画布为 None。作品级字段三处同名同型，发现页恒为 None。
    canvas_ref: CanvasRefOut | None = None


class AssetReferenceCandidateOut(BaseModel):
    asset_id: uuid.UUID
    preview_url: str
    mime_type: str
    size_bytes: int
    width: int | None = None
    height: int | None = None
    created_at: datetime


class AssetReferenceCandidatesOut(BaseModel):
    items: list[AssetReferenceCandidateOut]
    next_cursor: str | None = None


class AssetAudioCandidateOut(BaseModel):
    asset_id: uuid.UUID
    download_url: str
    mime_type: str
    size_bytes: int
    duration_seconds: float | None = None
    prompt: str
    model_id: str
    created_at: datetime


class AssetAudioCandidatesOut(BaseModel):
    items: list[AssetAudioCandidateOut]
    next_cursor: str | None = None


class AssetVideoCandidateOut(BaseModel):
    asset_id: uuid.UUID
    download_url: str
    thumbnail_url: str | None = None
    mime_type: str
    size_bytes: int
    duration_seconds: float | None = None
    prompt: str | None = None
    model_id: str | None = None
    created_at: datetime


class AssetVideoCandidatesOut(BaseModel):
    items: list[AssetVideoCandidateOut]
    next_cursor: str | None = None


class AssetAliveIn(BaseModel):
    """Batch alive-check input — list of asset ids to probe."""

    ids: list[uuid.UUID] = Field(default_factory=list, max_length=64)


class AssetAliveOut(BaseModel):
    """Batch alive-check output — subset that is not soft-deleted."""

    alive_ids: list[uuid.UUID]


class AssetBatchDeleteIn(BaseModel):
    """批量软删入参 — 最多 100 个 asset_id,前端 UI 已限到此上限。"""

    asset_ids: list[uuid.UUID] = Field(..., min_length=1, max_length=100)


class AssetBatchDeleteOut(BaseModel):
    """批量软删结果 — 给前端 cache 抽掉 deleted_ids,not_found_count 仅供 toast 提示。"""

    deleted_count: int
    not_found_count: int
    deleted_ids: list[uuid.UUID]


class AssetTextOut(BaseModel):
    """GET /assets/{id}/text：文本作品全文（浏览器不直连对象存储，text spec §4.3）。"""

    text: str
    char_count: int
    truncated: bool
