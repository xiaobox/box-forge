"""Google Veo 系（Veo 3.1 / 3.1 Fast 文生视频，Veo 3.1 i2v）。

t2v 走 _veo_31_submit；i2v 与 t2v 共享 model id（靠 input.image / last_frame
是否存在区分），走 _veo_31_i2v_submit；i2v 的 input.image 是
{bytesBase64Encoded, mimeType} 对象（不带 data: 前缀）。
"""

from __future__ import annotations

import base64
from typing import Any

from app.providers.base import GenerationRequest
from app.providers.ucloud._common import ImageSlot, ModelEntry


def _veo_31_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    p = req.params
    input_section: dict[str, Any] = {"prompt": req.prompt}
    if p.get("negative_prompt"):
        input_section["negative_prompt"] = str(p["negative_prompt"])
    return {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": {
            "duration": int(p.get("duration", 6)),
            "aspect_ratio": p.get("aspect_ratio", "16:9"),
            "resolution": p.get("resolution", "720p"),
            # 音轨开关由模型默认配置决定。
            "generate_audio": bool(entry.default_params.get("generate_audio", False)),
        },
    }


def _veo_31_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Veo-3.1 i2v：input.image / input.last_frame 是 {bytesBase64Encoded, mimeType} 对象。

    doc 明确说**纯 base64 编码、不带 data: 前缀**。共享 t2v 的 model id
    （veo-3.1-generate-001 / -fast-generate-001），靠 input 里有没有 image 区分模式。
    """
    p = req.params
    input_section: dict[str, Any] = {"prompt": req.prompt}
    if p.get("negative_prompt"):
        input_section["negative_prompt"] = str(p["negative_prompt"])
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": {
            "duration": int(p.get("duration", 6)),
            "aspect_ratio": p.get("aspect_ratio", "16:9"),
            "resolution": p.get("resolution", "720p"),
            # 音轨开关由模型默认配置决定。
            "generate_audio": bool(entry.default_params.get("generate_audio", False)),
        },
    }
    if not entry.image_input_slots or not req.input_assets:
        if entry.image_input_slots and entry.image_input_slots[0].required:
            raise ValueError("veo-3.1 i2v requires at least 1 input image")
        return body

    def _to_b64_obj(asset: Any) -> dict[str, str]:
        if not asset.raw_bytes:
            raise ValueError("veo-3.1 i2v requires raw_bytes (worker should pre-fetch)")
        mime = (asset.mime_type or "image/png").split(";")[0].strip()
        if mime not in ("image/jpeg", "image/png", "image/webp"):
            mime = "image/png"
        return {
            "bytesBase64Encoded": base64.b64encode(asset.raw_bytes).decode("ascii"),
            "mimeType": mime,
        }

    if len(req.input_assets) >= 1 and req.input_assets[0].asset_id:
        body["input"]["image"] = _to_b64_obj(req.input_assets[0])
    if (
        "image" not in body["input"]
        and entry.image_input_slots
        and entry.image_input_slots[0].required
    ):
        raise ValueError("veo-3.1 i2v requires at least 1 input image")
    if len(req.input_assets) >= 2 and req.input_assets[1].asset_id:
        body["input"]["last_frame"] = _to_b64_obj(req.input_assets[1])
    return body


# ---------- ModelEntry 行 ----------

ENTRY_VEO_3_1_GENERATE_001 = ModelEntry(
    logical_id="veo-3.1-generate-001",
    backend_model_id="veo-3.1-generate-001",
    kind="text_to_video",
    display_name="Veo 3.1（Google 标准）",
    description=(
        "Google 旗舰文生视频。镜头语言细腻、支持音轨（当前默认关闭）；"
        "提示词写细一点效果更好。720p / 1080p，4 / 6 / 8 秒。"
    ),
    supported_params={
        "duration": [4, 6, 8],
        "aspect_ratio": ["16:9", "9:16"],
        "resolution": ["720p", "1080p"],
    },
    # 用户内部口径 duration=6（doc default 8，我们偏好短片）；其余字段 doc default
    default_params={
        "duration": 6,
        "aspect_ratio": "16:9",
        "resolution": "720p",
        "generate_audio": False,
    },
    video_submit_builder=_veo_31_submit,
    supports_negative_prompt=True,
)

ENTRY_VEO_3_1_FAST_GENERATE_001 = ModelEntry(
    logical_id="veo-3.1-fast-generate-001",
    backend_model_id="veo-3.1-fast-generate-001",
    kind="text_to_video",
    display_name="Veo 3.1 Fast（Google 快速）",
    description="Veo 3.1 的快速版本。生成速度更快、单价更低、质量略有取舍；试稿和大量出片首选。",
    supported_params={
        "duration": [4, 6, 8],
        "aspect_ratio": ["16:9", "9:16"],
        "resolution": ["720p", "1080p"],
    },
    default_params={
        "duration": 6,
        "aspect_ratio": "16:9",
        "resolution": "720p",
        "generate_audio": False,
    },
    video_submit_builder=_veo_31_submit,
    supports_negative_prompt=True,
)

ENTRY_VEO_3_1_I2V = ModelEntry(
    logical_id="veo-3.1-i2v",
    backend_model_id="veo-3.1-generate-001",  # 真实 ID：与 t2v 共享，靠 input.image 区分
    kind="image_to_video",
    display_name="Veo 3.1 (Image to Video)",
    description=(
        "Google Veo 3.1 图生视频。高质量、支持音轨（当前默认关闭）；适合产品 / 角色单图驱动。"
    ),
    supported_params={
        "duration": [4, 6, 8],
        "aspect_ratio": ["16:9", "9:16"],
        "resolution": ["720p", "1080p"],
    },
    default_params={
        "duration": 6,
        "aspect_ratio": "16:9",
        "resolution": "720p",
        "generate_audio": False,
    },
    video_submit_builder=_veo_31_i2v_submit,
    supports_negative_prompt=True,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="作为视频起手帧；模型从这一帧开始生成。",
        ),
        ImageSlot(
            key="last_frame",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
        ),
    ),
)
