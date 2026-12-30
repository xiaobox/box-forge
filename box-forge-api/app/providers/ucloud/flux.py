"""Black Forest Labs Flux 系（Kontext Pro/Max、Flux 2 Pro、Flux Pro 1.1、Flux.1 Dev）。

Kontext Max/Multi 走 OpenAI-compat /v1/images/generations；其余 Pro/2-Pro/1.1
走专属端点（/v1/flux-kontext-pro 等）。Flux.1 Dev 走 OpenAI-compat 单图编辑形态
（复用 _common._image_edit_single_body）。
"""

from __future__ import annotations

from typing import Any

from app.providers.base import GenerationRequest
from app.providers.ucloud._common import ImageSlot, ModelEntry, _image_edit_single_body


def _strip_data_url_prefix(url: str) -> str:
    """Flux 专属端点（/v1/flux-2-pro / flux-kontext-pro / flux-pro-1.1）要裸 base64，
    不接受 RFC 2397 data URL 前缀。HTTP(S) URL 原样返回。"""
    if url.startswith("data:") and ";base64," in url:
        return url.split(";base64,", 1)[1]
    return url


def _flux_kontext_max_common_params(body: dict[str, Any], req: GenerationRequest) -> None:
    """补全 black-forest-labs/flux-kontext-max/{multi,text-to-image} 文档列出的参数。"""
    p = req.params
    if "n" in p:
        body["n"] = int(p["n"])
    if "aspect_ratio" in p:
        body["aspect_ratio"] = p["aspect_ratio"]
    if "seed" in p:
        body["seed"] = int(p["seed"])
    if "steps" in p:
        body["steps"] = int(p["steps"])
    if "guidance_scale" in p:
        body["guidance_scale"] = float(p["guidance_scale"])
    if "negative_prompt" in p:
        body["negative_prompt"] = p["negative_prompt"]
    if "output_format" in p:
        body["output_format"] = p["output_format"]


def _flux_kontext_multi_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Flux Kontext max/multi：OpenAI-compat /v1/images/generations，body.images = array。

    文档参数：prompt, model, images (array, 必), n (1-4), aspect_ratio,
    seed, steps (1-50), guidance_scale (1-10), negative_prompt, response_format。
    """
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
    }
    _flux_kontext_max_common_params(body, req)

    if not entry.image_input_slots:
        raise ValueError("flux kontext multi entry must declare 1 multi-bag slot")
    slot = entry.image_input_slots[0]  # 约定：multi 模型只声明 1 个 multi-bag slot
    images: list[str] = []
    for i in range(slot.max_count):
        if i < len(req.input_assets):
            asset = req.input_assets[i]
            url = asset.data_url or asset.presigned_url
            if url:
                images.append(url)
    if not images:
        if slot.required:
            raise ValueError(f"flux kontext multi requires '{slot.key}' (at least 1 image)")
    else:
        body[slot.key] = images
    return body


def _flux_kontext_pro_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Flux Kontext Pro 专属端点 /v1/flux-kontext-pro。

    与 max 系（OpenAI-compat）不同：
    - 不带 model 字段（端点本身指定模型）
    - 多图通过 input_image / input_image_2 / input_image_3 / input_image_4
      4 个独立字段，**不是** images 数组
    - 文档参数：prompt, input_image_*, seed, aspect_ratio, output_format,
      prompt_upsampling, safety_tolerance

    前端用 1 个 multi-bag slot（max_count=4）；builder 这里把 input_assets[0..3]
    顺序映射到 input_image / _2 / _3 / _4 字段。
    """
    p = req.params
    body: dict[str, Any] = {"prompt": req.prompt}
    if "aspect_ratio" in p:
        body["aspect_ratio"] = p["aspect_ratio"]
    if "output_format" in p:
        body["output_format"] = p["output_format"]
    if "seed" in p:
        body["seed"] = int(p["seed"])
    if "prompt_upsampling" in p:
        body["prompt_upsampling"] = bool(p["prompt_upsampling"])
    if "safety_tolerance" in p:
        body["safety_tolerance"] = int(p["safety_tolerance"])

    # 把 multi-bag slot 里的图按顺序映射到 input_image / _2 / _3 / _4
    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        flux_keys = ["input_image", "input_image_2", "input_image_3", "input_image_4"]
        for i in range(min(slot.max_count, len(flux_keys))):
            if i < len(req.input_assets):
                asset = req.input_assets[i]
                url = asset.data_url or asset.presigned_url
                if url:
                    body[flux_keys[i]] = _strip_data_url_prefix(url)
        # 第 0 个 slot required 但没传图 → 报错
        if slot.required and "input_image" not in body:
            raise ValueError(f"flux-kontext-pro multi requires '{slot.key}' (at least 1 image)")
    return body


def _flux_2_pro_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Flux 2 Pro 专属端点 /v1/flux-2-pro。

    支持 1-8 张参考图（input_image / _2..8）；用 width/height 替代 aspect_ratio。
    body 不含 model 字段。
    """
    p = req.params
    body: dict[str, Any] = {"prompt": req.prompt}
    if "width" in p:
        body["width"] = int(p["width"])
    if "height" in p:
        body["height"] = int(p["height"])
    if "seed" in p:
        body["seed"] = int(p["seed"])
    if "safety_tolerance" in p:
        body["safety_tolerance"] = int(p["safety_tolerance"])
    if "output_format" in p:
        body["output_format"] = p["output_format"]

    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        flux_keys = [
            "input_image",
            "input_image_2",
            "input_image_3",
            "input_image_4",
            "input_image_5",
            "input_image_6",
            "input_image_7",
            "input_image_8",
        ]
        for i in range(min(slot.max_count, len(flux_keys))):
            if i < len(req.input_assets):
                asset = req.input_assets[i]
                url = asset.data_url or asset.presigned_url
                if url:
                    body[flux_keys[i]] = _strip_data_url_prefix(url)
        if slot.required and "input_image" not in body:
            raise ValueError(f"flux-2-pro multi requires '{slot.key}' (at least 1 image)")
    return body


def _flux_pro_1_1_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Flux Pro 1.1 专属端点 /v1/flux-pro-1.1。

    只支持 1 张参考图（image_prompt 字段）。width/height 范围 256-1440，32 倍数。
    """
    p = req.params
    body: dict[str, Any] = {"prompt": req.prompt}
    if "width" in p:
        body["width"] = int(p["width"])
    if "height" in p:
        body["height"] = int(p["height"])
    if "seed" in p:
        body["seed"] = int(p["seed"])
    if "safety_tolerance" in p:
        body["safety_tolerance"] = int(p["safety_tolerance"])
    if "prompt_upsampling" in p:
        body["prompt_upsampling"] = bool(p["prompt_upsampling"])
    if "output_format" in p:
        body["output_format"] = p["output_format"]

    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        if req.input_assets:
            asset = req.input_assets[0]
            url = asset.data_url or asset.presigned_url
            if url:
                body["image_prompt"] = _strip_data_url_prefix(url)
        if slot.required and "image_prompt" not in body:
            raise ValueError("flux-pro-1.1 requires image_prompt")
    return body


def _flux_kontext_t2i_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Flux Kontext max/text-to-image：纯文生图，无 image 字段。

    文档参数：prompt, model, n (1-4), aspect_ratio (9 选项), seed,
    steps (1-50), guidance_scale (1-10), negative_prompt, response_format。
    """
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
    }
    _flux_kontext_max_common_params(body, req)
    return body


# ---------- ModelEntry 行 ----------

ENTRY_FLUX_KONTEXT_PRO = ModelEntry(
    logical_id="flux-kontext-pro",
    backend_model_id="flux-kontext-pro",
    kind="text_to_image",
    display_name="Flux Kontext Pro（文生图）",
    description="Black Forest Labs Flux Kontext Pro 文生图。高画质、风格化强；"
    "⚠️ 提示词建议用英文（中文出图不准）。",
    supported_params={
        "aspect_ratio": ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "9:21"],
        "output_format": ["png", "jpeg"],
        "safety_tolerance": [1, 2, 3, 4, 5, 6],
        "prompt_upsampling": [False, True],
    },
    default_params={},
    image_body_builder=_flux_kontext_pro_body,
    endpoint_path="/v1/flux-kontext-pro",
    supports_seed=True,
)

ENTRY_FLUX_KONTEXT_PRO_MULTI = ModelEntry(
    logical_id="flux-kontext-pro-multi",
    backend_model_id="flux-kontext-pro",
    kind="text_to_image",
    display_name="Flux Kontext Pro（多图融合）",
    description="Flux Kontext Pro 多图融合。1 - 4 张参考图；高画质、风格化强；"
    "⚠️ 提示词建议用英文（中文出图不准）。",
    supported_params={
        "aspect_ratio": ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "9:21"],
        "output_format": ["png", "jpeg"],
        "safety_tolerance": [1, 2, 3, 4, 5, 6],
        "prompt_upsampling": [False, True],
    },
    default_params={},
    image_body_builder=_flux_kontext_pro_body,
    endpoint_path="/v1/flux-kontext-pro",
    image_input_slots=(
        ImageSlot(
            key="input_image",  # 仅作前端展示标识；builder 自己映射 _2/_3/_4
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
    supports_seed=True,
)

ENTRY_FLUX_2_PRO = ModelEntry(
    logical_id="flux-2-pro",
    backend_model_id="flux-2-pro",
    kind="text_to_image",
    display_name="Flux 2 Pro（文生图）",
    description="Black Forest Labs Flux 2 Pro 文生图，新一代旗舰。原生多语言、"
    "中文直出；支持任意分辨率（32 倍数）。",
    supported_params={
        "width": [768, 1024, 1280, 1536, 2048],
        "height": [768, 1024, 1280, 1536, 2048],
        "output_format": ["png", "jpeg"],
        "safety_tolerance": [1, 2, 3, 4, 5, 6],
    },
    # doc 无明示 default；1024x1024 + png 是 BFL 通用合理 default
    default_params={"width": 1024, "height": 1024, "output_format": "png"},
    image_body_builder=_flux_2_pro_body,
    endpoint_path="/v1/flux-2-pro",
    supports_seed=True,
)

ENTRY_FLUX_2_PRO_MULTI = ModelEntry(
    logical_id="flux-2-pro-multi",
    backend_model_id="flux-2-pro",
    kind="text_to_image",
    display_name="Flux 2 Pro（多图融合）",
    description="Flux 2 Pro 多图融合。最多 8 张参考图；原生多语言、中文直出。",
    supported_params={
        "width": [768, 1024, 1280, 1536, 2048],
        "height": [768, 1024, 1280, 1536, 2048],
        "output_format": ["png", "jpeg"],
        "safety_tolerance": [1, 2, 3, 4, 5, 6],
    },
    default_params={"width": 1024, "height": 1024, "output_format": "png"},
    image_body_builder=_flux_2_pro_body,
    endpoint_path="/v1/flux-2-pro",
    image_input_slots=(
        ImageSlot(
            key="input_image",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 8 张；首张必传。",
            max_count=8,
        ),
    ),
    supports_seed=True,
)

ENTRY_FLUX_PRO_1_1 = ModelEntry(
    logical_id="flux-pro-1.1",
    backend_model_id="flux-pro-1.1",
    kind="text_to_image",
    display_name="Flux Pro 1.1（文生图）",
    description="Black Forest Labs Flux Pro 1.1 文生图，经典版。"
    "⚠️ 提示词建议用英文（中文出图不准）。",
    supported_params={
        "width": [512, 768, 1024, 1280, 1440],
        "height": [512, 768, 1024, 1280, 1440],
        "safety_tolerance": [1, 2, 3, 4, 5, 6],
        "output_format": ["png", "jpeg"],
        "prompt_upsampling": [False, True],
    },
    # doc default safety_tolerance=2 / output_format=png；width/height doc 无 default，
    # 取 1024x1024 合理（BFL 通用），prompt_upsampling=false 是 doc default
    default_params={
        "width": 1024,
        "height": 1024,
        "safety_tolerance": 2,
        "output_format": "png",
        "prompt_upsampling": False,
    },
    image_body_builder=_flux_pro_1_1_body,
    endpoint_path="/v1/flux-pro-1.1",
    supports_seed=True,
)

ENTRY_FLUX_PRO_1_1_EDIT = ModelEntry(
    logical_id="flux-pro-1.1-edit",
    backend_model_id="flux-pro-1.1",
    kind="text_to_image",
    display_name="Flux Pro 1.1（带参考图）",
    description="Flux Pro 1.1 带参考图。1 张参考图作风格引导；⚠️ 提示词建议用英文（中文出图不准）。",
    supported_params={
        "width": [512, 768, 1024, 1280, 1440],
        "height": [512, 768, 1024, 1280, 1440],
        "safety_tolerance": [1, 2, 3, 4, 5, 6],
        "output_format": ["png", "jpeg"],
        "prompt_upsampling": [False, True],
    },
    default_params={
        "width": 1024,
        "height": 1024,
        "safety_tolerance": 2,
        "output_format": "png",
        "prompt_upsampling": False,
    },
    image_body_builder=_flux_pro_1_1_body,
    endpoint_path="/v1/flux-pro-1.1",
    image_input_slots=(
        ImageSlot(
            key="image_prompt",
            label="参考图",
            required=True,
            description="单张参考图。",
            max_count=1,
        ),
    ),
    supports_seed=True,
)

ENTRY_FLUX_1_DEV = ModelEntry(
    logical_id="black-forest-labs/flux.1-dev",
    backend_model_id="black-forest-labs/flux.1-dev",
    kind="text_to_image",
    display_name="Flux.1 Dev（开源）",
    description="Black Forest Labs Flux.1 Dev 文生图，开源轻量。一次 1 - 4 张；"
    "⚠️ 提示词建议用英文（中文出图不准）。",
    supported_params={
        "n": [1, 2, 3, 4],
        "size": ["1024x1024", "768x1024", "1024x768", "1536x1024", "1024x1536"],
        "steps": [10, 20, 30, 50],
        "guidance_scale": [1.5, 2.5, 5.0, 7.0],
    },
    # doc default steps=20 / guidance_scale=2.5
    default_params={"steps": 20, "guidance_scale": 2.5},
    image_body_builder=_image_edit_single_body,  # 同 Qwen-Image-Edit 形态（image 单字段）
    # 注意：本 entry 不带 slot 暴露成纯 t2i，不传 image 字段；下面有 -edit 变体
    supports_seed=True,
)

ENTRY_FLUX_1_DEV_EDIT = ModelEntry(
    logical_id="black-forest-labs/flux.1-dev-edit",
    backend_model_id="black-forest-labs/flux.1-dev",
    kind="text_to_image",
    display_name="Flux.1 Dev（带参考图）",
    description="Flux.1 Dev 带参考图。1 张参考图 + 改图强度可调；"
    "⚠️ 提示词建议用英文（中文出图不准）。",
    supported_params={
        "n": [1, 2, 3, 4],
        "size": ["1024x1024", "768x1024", "1024x768"],
        "strength": [0.5, 0.7, 0.8, 0.9, 1.0],
        "steps": [10, 20, 30, 50],
        "guidance_scale": [1.5, 2.5, 5.0, 7.0],
    },
    default_params={"strength": 0.8, "steps": 20, "guidance_scale": 2.5},
    image_body_builder=_image_edit_single_body,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="单张参考图。",
            max_count=1,
        ),
    ),
    supports_seed=True,
)

ENTRY_FLUX_KONTEXT_MAX = ModelEntry(
    logical_id="flux-kontext-max",
    backend_model_id="black-forest-labs/flux-kontext-max/text-to-image",
    kind="text_to_image",
    display_name="Flux Kontext Max（文生图）",
    description="Black Forest Labs Flux Kontext Max 文生图，旗舰版。质量最高、最贵；中文直出。",
    # ⚠️ n 不开放给前端:doc 列出支持 [1..4],但 2026-05-26 实测上游不管 body.n 多少
    # 永远只返 data[0] 一张图(prod DB 多条 params.n=4 generation 都拿到 data_len=1)。
    # 加回前请实测 (curl 上游 + data 数组长度 = n) 后再放开 supported_params['n']。
    supported_params={
        "aspect_ratio": ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "9:21", "3:2", "2:3"],
        "steps": [10, 20, 30, 50],
        "guidance_scale": [1.5, 2.5, 5.0, 7.0],
    },
    # doc default steps=20 / guidance_scale=2.5
    default_params={"steps": 20, "guidance_scale": 2.5},
    image_body_builder=_flux_kontext_t2i_body,
    supports_seed=True,
)

ENTRY_FLUX_KONTEXT_MAX_MULTI = ModelEntry(
    logical_id="flux-kontext-max-multi",
    backend_model_id="black-forest-labs/flux-kontext-max/multi",
    kind="text_to_image",
    display_name="Flux Kontext Max（多图融合）",
    description=(
        "Black Forest Labs Flux Kontext Max 多图融合，旗舰编辑版。1 - 4 张参考图；中文直出。"
    ),
    # ⚠️ n 不开放:同源端点 (kontext-max 系列) 上游实测忽略 body.n,只返 1 张;
    # 跟 ENTRY_FLUX_KONTEXT_MAX 同因 — 加回前先 curl 实测。
    supported_params={
        "aspect_ratio": ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "9:21", "3:2", "2:3"],
        "steps": [10, 20, 30, 50],
        "guidance_scale": [1.5, 2.5, 5.0, 7.0],
    },
    default_params={"steps": 20, "guidance_scale": 2.5},
    image_body_builder=_flux_kontext_multi_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
    supports_seed=True,
)
