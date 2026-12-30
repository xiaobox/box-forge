"""OpenAI Sora 2 系（t2v + i2v）。"""

from __future__ import annotations

from typing import Any

from app.providers.base import GenerationRequest
from app.providers.ucloud._common import ImageSlot, ModelEntry


def _sora_2_t2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    p = req.params
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": {
            "size": p.get("size", "720x1280"),
            "duration": int(p.get("duration", 4)),
        },
    }


def _sora2_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """OpenAI/Sora2-I2V: first_frame_url + prompt + size + duration。"""
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,  # openai/sora-2/image-to-video
        "input": {"prompt": req.prompt},
        "parameters": {
            "size": p.get("size", "720x1280"),
            "duration": int(p.get("duration", 4)),
        },
    }
    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        if req.input_assets:
            asset = req.input_assets[0]
            url = asset.data_url or asset.presigned_url
            if url:
                body["input"]["first_frame_url"] = url
        if "first_frame_url" not in body["input"] and slot.required:
            raise ValueError("sora2 i2v requires first_frame_url")
    return body


# ---------- ModelEntry 行 ----------

ENTRY_SORA_2_T2V = ModelEntry(
    logical_id="openai/sora-2/text-to-video",
    backend_model_id="openai/sora-2/text-to-video",
    kind="text_to_video",
    display_name="Sora 2 T2V（OpenAI）",
    description=(
        "OpenAI 旗舰文生视频。物理真实、镜头叙事强，适合电影感长镜头；720p 横竖屏，4 / 8 / 12 秒。"
    ),
    supported_params={
        "size": ["720x1280", "1280x720"],
        "duration": [4, 8, 12],
    },
    # doc default size=720x1280 / duration=4
    default_params={"size": "720x1280", "duration": 4},
    video_submit_builder=_sora_2_t2v_submit,
)

ENTRY_SORA_2_I2V = ModelEntry(
    logical_id="OpenAI/Sora2-I2V",
    backend_model_id="openai/sora-2/image-to-video",
    kind="image_to_video",
    display_name="Sora 2 I2V（OpenAI）",
    description=(
        "OpenAI Sora 2 图生视频。给一张图，它续写动起来；参考图必须与所选输出尺寸完全一致。"
    ),
    supported_params={
        "size": ["720x1280", "1280x720"],
        "duration": [4, 8, 12],
    },
    default_params={"size": "720x1280", "duration": 4},
    video_submit_builder=_sora2_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="作为视频起手帧。",
        ),
    ),
)
