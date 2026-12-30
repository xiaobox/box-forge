"""可灵数字人模型记录。直连 provider 不复用 UCloud ModelEntry（不同 provider 族）。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.core.upload_limits import MAX_AVATAR_IMAGE_UPLOAD_BYTES, STRICT_JPEG_PNG_IMAGE_MIME_TYPES


@dataclass(frozen=True)
class KlingAvatarModel:
    logical_id: str
    display_name: str
    description: str
    mode: str  # "std" | "pro"


KLING_AVATAR_STD = KlingAvatarModel(
    logical_id="Kling-Avatar",
    display_name="720p + 30FPS",
    description="标准模式（std），上传形象图 + 音频/文字，生成开口说话的口播视频。",
    mode="std",
)

KLING_AVATAR_PRO = KlingAvatarModel(
    logical_id="Kling-Avatar-Pro",
    display_name="1080p + 30FPS",
    description="专家模式（pro），高表现模式，生成视频质量更佳。",
    mode="pro",
)

KLING_AVATAR_MODELS: tuple[KlingAvatarModel, ...] = (KLING_AVATAR_STD, KLING_AVATAR_PRO)


def list_kling_models() -> tuple[KlingAvatarModel, ...]:
    return KLING_AVATAR_MODELS


def kling_to_model_info(model: KlingAvatarModel) -> dict[str, Any]:
    """→ ModelInfoOut 兼容 dict。数字人表单是 bespoke（非 slot 驱动），

    image_input_slots 仅声明参考图（前端复用 InputAssetPicker）；音频/TTS 由
    AvatarPromptForm 专门处理，不走通用 slot 系统。
    """
    return {
        "model_id": model.logical_id,
        "kind": "digital_human",
        "display_name": model.display_name,
        "description": model.description,
        "supported_params": {},
        "default_params": {},
        "provider_name": "kling_avatar",
        "vendor": "kuaishou",
        "capability": "digital_human",
        "image_input_slots": [
            {
                "key": "image",
                "label": "形象参考图",
                "required": True,
                "description": "人物 / 角色图，建议选择清晰正脸或半身像。",
                "max_count": 1,
                "max_bytes": MAX_AVATAR_IMAGE_UPLOAD_BYTES,
                "max_bytes_source": "model",
                "allowed_mime_types": list(STRICT_JPEG_PNG_IMAGE_MIME_TYPES),
                "min_width": 300,
                "min_height": 300,
                "min_aspect_ratio": 1 / 2.5,
                "max_aspect_ratio": 2.5,
            }
        ],
        "video_input_slots": [],
        "supports_negative_prompt": False,
        "supports_multi_shot": False,
        "supports_seed": False,
        "prompt_max_length": 2500,
        "negative_prompt_max_length": 4000,
    }
