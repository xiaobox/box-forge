"""TTS 预览请求/响应 schema。文本/语速的边界校验交给 tts_validation 单一来源。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class TtsPreviewRequest(BaseModel):
    text: str
    voice_id: str
    voice_language: Literal["zh", "en"] = "zh"
    voice_speed: float = 1.0


class TtsPreviewOut(BaseModel):
    audio_url: str
    token: str
    content_type: str


class TtsVoicePreviewIn(BaseModel):
    """音色试听：固定短句 + 音色，全局缓存复用（设计契约 §4）。"""

    model_id: str = Field(..., max_length=128)
    voice_id: str = Field(..., max_length=128)


class TtsVoicePreviewOut(BaseModel):
    audio_url: str
