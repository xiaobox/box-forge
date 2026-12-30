"""元信息 / 平台级 schema（health、model info 等）。"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.providers.base import GenerationKind


class HealthOut(BaseModel):
    status: str
    service: str


class AppVersionOut(BaseModel):
    version: str
    service: str = "box-forge"


# Note: ImageInputSlotOut and VideoInputSlotOut are intentionally parallel — they mirror
# ImageSlot / VideoSlot in app.providers._common which are separate types that may diverge.
# Do NOT consolidate them.
class ImageInputSlotOut(BaseModel):
    key: str
    label: str
    required: bool
    description: str
    max_count: int
    max_bytes: int | None = None
    max_bytes_source: Literal["model", "platform"] = "platform"
    allowed_mime_types: list[str] = []
    min_width: int | None = None
    min_height: int | None = None
    max_width: int | None = None
    max_height: int | None = None
    min_aspect_ratio: float | None = None
    max_aspect_ratio: float | None = None


class VideoInputSlotOut(BaseModel):
    key: str
    label: str
    required: bool
    description: str
    max_count: int
    min_width: int | None = None
    min_height: int | None = None
    max_width: int | None = None
    max_height: int | None = None
    min_fps: float | None = None
    max_fps: float | None = None


class TtsVoiceOut(BaseModel):
    voice_id: str
    name: str
    languages: list[str]
    gender: str
    description: str = ""


class TtsSoundEffectOut(BaseModel):
    effect_id: str
    name: str


class TtsInfoOut(BaseModel):
    voices: list[TtsVoiceOut]
    languages: list[str] = []
    language_param: str = ""
    emotions: list[str] = []
    speed_range: list[float] | None = None
    vol_range: list[float] | None = None
    pitch_range: list[int] | None = None
    formats: list[str] = []
    sample_rates: list[int] = []
    bitrates: list[int] = []
    supports_pause_markup: bool = False
    interjections: list[str] = []
    supports_pronunciation_dict: bool = False
    supports_voice_mix: bool = False
    supports_voice_modify: bool = False
    sound_effects: list[TtsSoundEffectOut] = []
    supports_voice_clone: bool = False
    supports_emotion_control: bool = False


class ModelAvailabilityOut(BaseModel):
    """平台级可用模型 id 全集（未过 F7 团队权限）。前端判「已下架」用。"""

    platform_model_ids: list[str]


class PromptPolicyOut(BaseModel):
    """模型提示词提交合同；UCloud live 值同时携带实测端点与日期。"""

    limit_type: Literal["hard", "soft_truncate", "product_cap"]
    unit: Literal["unicode_codepoints"]
    max: int
    source: str
    verified_at: str
    endpoint: str | None = None
    note: str = ""


class ImageSizePolicyOut(BaseModel):
    """Output size presets plus constraints on custom WIDTHxHEIGHT strings."""

    presets: list[str]
    dimension_separators: list[str] = Field(default_factory=lambda: ["x"])
    min_pixels: int
    max_pixels: int
    # Match Python float precision in generated clients at non-binary boundaries.
    min_aspect_ratio: float | None = Field(default=None, json_schema_extra={"format": "double"})
    max_aspect_ratio: float | None = Field(default=None, json_schema_extra={"format": "double"})


class ModelInfoOut(BaseModel):
    model_id: str
    kind: GenerationKind
    display_name: str
    description: str
    supported_params: dict[str, list[Any]]
    default_params: dict[str, Any]
    max_output_images: int = 4
    allows_image_only: bool = False
    image_size_policy: ImageSizePolicyOut | None = None
    requires_reference_media: bool = False
    provider_name: str
    vendor: str  # 小写 vendor key（derive_vendor），前端 ProviderIcon 上色 + F7 策略分组
    capability: Literal[
        "image", "video", "digital_human", "audio", "text"
    ]  # derive_capability(kind)
    image_input_slots: list[ImageInputSlotOut] = []
    video_input_slots: list[VideoInputSlotOut] = []
    supports_negative_prompt: bool = False
    supports_multi_shot: bool = False
    supports_seed: bool = False
    # 十进制字符串而非 JSON number：浏览器 Number 无法精确表达完整 int64。
    seed_min: str | None = None
    seed_max: str | None = None
    # 兼容旧前端的标量上限；真源是下方 PromptPolicy。GenerationCreate 的 32000
    # 只负责传输兜底，模型级限制由 registry policy 在前后端共同执行。
    prompt_max_length: int
    negative_prompt_max_length: int
    prompt_policy: PromptPolicyOut | None = None
    negative_prompt_policy: PromptPolicyOut | None = None
    tts: TtsInfoOut | None = None
