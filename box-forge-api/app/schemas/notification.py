"""user-scoped 通知事件 payload schema。

worker 在 generation 终态时发布到 `user:{owner_id}:notifications` channel。
前端 useNotificationStream 解析后写入 Zustand store。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

_MAX_ERROR_MESSAGE_CHARS = 512


class GenerationCompletedNotification(BaseModel):
    generation_id: uuid.UUID
    owner_user_id: uuid.UUID
    kind: Literal["image", "video", "digital_human", "audio", "text"]
    model_id: str
    status: Literal["succeeded", "failed"]
    asset_ids: list[uuid.UUID] = Field(default_factory=list)
    first_thumbnail_key: str | None = None
    # `error_code` 是 ProviderError 归一化后的枚举（quota_exceeded /
    # rate_limited / content_filtered / ...）。前端凭它走 errorLabels 字典翻译成
    # 中文友好标题；error_message 仍保留作为「技术细节」展开用。
    error_code: str | None = None
    error_message: str | None = None
    completed_at: datetime
    canvas_node_run_id: uuid.UUID | None = None

    @field_validator("error_message")
    @classmethod
    def _truncate_error(cls, v: str | None) -> str | None:
        if v is None:
            return None
        # generations.error_message 和 worker 均以 512 字符为上限。通知保持
        # 同样的有界摘要，避免把位于长 trace 后部的可行动原因（如
        # `.jfif` 不支持）截掉，同时不向 SSE/localStorage 透传无界文本。
        return v[:_MAX_ERROR_MESSAGE_CHARS]


class AssetDeletedNotification(BaseModel):
    """user-channel payload when a single asset is soft-deleted by its owner.

    `generation_id` 在 asset 来自 generation 输出时携带，便于前端就地把这张
    asset 从对应 generation 的卡片里去掉；上传产生的 asset 没有 generation_id。
    """

    asset_id: uuid.UUID
    generation_id: uuid.UUID | None = None
