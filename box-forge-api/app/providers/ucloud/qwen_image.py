"""阿里 Qwen-Image 系（Qwen-Image / Qwen-Image-Edit）。

t2i 走自定义 _qwen_image_body（无 n 参数），edit 走共享的 _image_edit_single_body。
"""

from __future__ import annotations

import base64
from typing import Any

from app.core.upload_limits import MAX_STRICT_IMAGE_INPUT_BYTES
from app.providers.base import GenerationRequest
from app.providers.ucloud._common import (
    ImageSizePolicy,
    ImageSlot,
    ModelEntry,
    _image_edit_single_body,
    validate_image_size,
    validate_prompt_contract,
)

QWEN_IMAGE_EDIT_MAX_INPUT_BYTES = MAX_STRICT_IMAGE_INPUT_BYTES


def _qwen_image_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Qwen/Qwen-Image：仅 prompt + size + seed，**无 n 参数**。"""
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
        "size": p.get("size", "1024x1024"),
    }
    if "seed" in p:
        body["seed"] = int(p["seed"])
    return body


# ---------- ModelEntry 行 ----------

ENTRY_QWEN_IMAGE = ModelEntry(
    logical_id="Qwen/Qwen-Image",
    backend_model_id="Qwen/Qwen-Image",
    kind="text_to_image",
    display_name="通义千问图像（Qwen-Image）",
    description="阿里通义千问文生图。中文提示词理解强；一次 1 张。",
    supported_params={
        "size": ["1024x1024", "768x1024", "1024x768", "1536x1024", "1024x1536"],
    },
    default_params={},
    image_body_builder=_qwen_image_body,
    supports_seed=True,
)

ENTRY_QWEN_IMAGE_EDIT = ModelEntry(
    logical_id="Qwen/Qwen-Image-Edit",
    backend_model_id="Qwen/Qwen-Image-Edit",
    kind="text_to_image",
    display_name="通义千问图像编辑（Qwen-Image-Edit）",
    description="阿里通义千问图像编辑。一张参考图按提示词改写：局部修改 / 风格化 / 扩图。",
    supported_params={
        "size": ["1024x1024", "768x1024", "1024x768", "1536x1024", "1024x1536"],
    },
    default_params={},
    image_body_builder=_image_edit_single_body,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="要编辑的原图；必传一张。",
            max_bytes=QWEN_IMAGE_EDIT_MAX_INPUT_BYTES,
        ),
    ),
    supports_seed=True,
)

# 3.0 is a separate contract; historical Qwen IDs above remain unchanged.
QWEN_IMAGE_3_IDS = frozenset(
    {
        "qwen-image-3.0",
        "qwen-image-3.0-edit",
        "qwen-image-3.0-pro",
        "qwen-image-3.0-pro-edit",
    }
)
QWEN_IMAGE_ONLY_INSTRUCTION = "根据参考图生成图像，保留主体、构图和风格。"
QWEN_IMAGE_3_MIME_TYPES = (
    "image/jpeg",
    "image/png",
    "image/bmp",
    "image/tiff",
    "image/webp",
    "image/gif",
)
QWEN_IMAGE_3_PARAM_KEYS = (
    "n",
    "size",
    "seed",
    "negative_prompt",
    "watermark",
    "prompt_extend",
    "prompt_extend_mode",
    "enable_thinking",
)


def validate_qwen_image_3_request(req: GenerationRequest, entry: ModelEntry) -> None:
    """Pure, shared final contract. No coercion, truncation, I/O or request mutation."""
    if entry.logical_id not in QWEN_IMAGE_3_IDS:
        raise ValueError("not a Qwen Image 3.0 model")
    p = {**entry.default_params, **req.params}
    n = p.get("n", 1)
    if type(n) is not int or not 1 <= n <= 6:
        raise ValueError("n must be an integer between 1 and 6")
    if "seed" in p:
        seed = p["seed"]
        if type(seed) is not int or not 0 <= seed <= 2_147_483_647:
            raise ValueError("seed must be an integer between 0 and 2147483647")
    for key in ("watermark", "prompt_extend", "enable_thinking"):
        if key in p and type(p[key]) is not bool:
            raise ValueError(f"{key} must be a boolean")
    if "negative_prompt" in p and not isinstance(p["negative_prompt"], str):
        raise ValueError("negative_prompt must be a string")
    mode = p.get("prompt_extend_mode", "direct")
    if mode not in ("direct", "agent"):
        raise ValueError("prompt_extend_mode must be direct or agent")
    count = len(req.input_assets)
    if entry.allows_image_only:
        if not 1 <= count <= 3:
            raise ValueError("Qwen Image 3.0 edit requires 1–3 reference images")
        if mode == "agent":
            raise ValueError("prompt_extend_mode agent is only supported for text-to-image")
        if any(
            not (asset.data_url or asset.presigned_url or asset.raw_bytes)
            for asset in req.input_assets
        ):
            raise ValueError("reference image content is missing")
    elif count:
        raise ValueError("text-to-image model does not accept reference images; use edit")
    elif not req.prompt.strip():
        raise ValueError("prompt is required for text-to-image")
    validate_prompt_contract(req, entry)
    if len(req.prompt) > 32_000:
        raise ValueError("prompt must be <= 32000 chars")
    negative = p.get("negative_prompt")
    if isinstance(negative, str) and len(negative) > 32_000:
        raise ValueError("negative_prompt must be <= 32000 chars")
    validate_image_size(p, entry)


def normalize_qwen_image_3_size(size: str) -> str:
    """Canonicalize an already validated Qwen size for storage/UI; auto stays auto."""
    return size.replace("*", "x")


def _qwen_image_3_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    validate_qwen_image_3_request(req, entry)
    p = {**entry.default_params, **req.params}
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt if req.prompt.strip() else QWEN_IMAGE_ONLY_INSTRUCTION,
    }
    for key in QWEN_IMAGE_3_PARAM_KEYS:
        if key in p:
            if key == "size":
                if p[key] != "auto":
                    body[key] = p[key].replace("x", "*")
            else:
                body[key] = p[key]
    if req.input_assets:
        # Preserve original GIF/TIFF bytes in DataURLs, never convert to PNG.
        body["images"] = [
            asset.data_url
            or (
                f"data:{asset.mime_type};base64,{base64.b64encode(asset.raw_bytes).decode('ascii')}"
                if asset.raw_bytes
                else asset.presigned_url
            )
            for asset in req.input_assets
        ]
    return body


def build_qwen_image_3_task_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    sync = _qwen_image_3_body(req, entry)
    return {
        "model": sync["model"],
        "input": {key: sync[key] for key in ("prompt", "images", "negative_prompt") if key in sync},
        "parameters": {
            key: sync[key]
            for key in QWEN_IMAGE_3_PARAM_KEYS
            if key in sync and key != "negative_prompt"
        },
    }


def _qwen_image_3_entry(backend: str, *, edit: bool = False) -> ModelEntry:
    return ModelEntry(
        logical_id=backend + ("-edit" if edit else ""),
        backend_model_id=backend,
        kind="text_to_image",
        display_name="Qwen Image 3.0"
        + (" Pro" if backend.endswith("pro") else "")
        + (" · 编辑" if edit else ""),
        description="通义千问图像 3.0；最多生成六张。"
        + (
            "支持 1–3 张参考图；留空提示词时默认保留主体、构图和风格。"
            if edit
            else "支持直接或智能体扩写。"
        ),
        supported_params={
            "size": ["auto", "1024x1024", "1536x1024", "1024x1536", "2048x2048"],
            "n": [1, 2, 3, 4, 5, 6],
            "watermark": [False, True],
            "prompt_extend": [True, False],
            "prompt_extend_mode": ["direct"] if edit else ["direct", "agent"],
            "enable_thinking": [True, False],
        },
        default_params={
            "size": "auto",
            "n": 1,
            "watermark": False,
            "prompt_extend": True,
            "prompt_extend_mode": "direct",
            "enable_thinking": True,
        },
        image_size_policy=ImageSizePolicy(
            presets=("auto",),
            min_pixels=262144,
            max_pixels=4194304,
            min_aspect_ratio=1 / 8,
            max_aspect_ratio=8,
            dimension_separators=("x", "*"),
        ),
        image_body_builder=_qwen_image_3_body,
        image_input_slots=(
            ImageSlot(
                key="images",
                label="参考图",
                required=True,
                max_count=3,
                max_bytes=10 * 1024 * 1024,
                allowed_mime_types=QWEN_IMAGE_3_MIME_TYPES,
                min_width=384,
                min_height=384,
                max_width=2048,
                max_height=2048,
            ),
        )
        if edit
        else (),
        supports_seed=True,
        supports_negative_prompt=True,
        max_output_images=6,
        allows_image_only=edit,
    )


ENTRY_QWEN_IMAGE_3 = _qwen_image_3_entry("qwen-image-3.0")
ENTRY_QWEN_IMAGE_3_EDIT = _qwen_image_3_entry("qwen-image-3.0", edit=True)
ENTRY_QWEN_IMAGE_3_PRO = _qwen_image_3_entry("qwen-image-3.0-pro")
ENTRY_QWEN_IMAGE_3_PRO_EDIT = _qwen_image_3_entry("qwen-image-3.0-pro", edit=True)
