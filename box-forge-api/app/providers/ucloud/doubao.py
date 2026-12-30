"""字节豆包系（Seedream 图像 + Seedance 视频）。

- Seedream 4.5 / 5.0：t2i 走 _doubao_seedream_body，edit 走 _doubao_seedream_edit_body
- Seedance 1.5 / 2.0：input.content[] 数组协议（同时兼 t2v / i2v / r2v），
  Seedance 2.0 的 t2v 与 r2v 都支持叠加 reference_video / reference_audio；
  i2v（first/last_frame）与 reference media 互斥（实测 400），不接。
"""

from __future__ import annotations

import re
from typing import Any

from app.core.input_assets import RuleViolation
from app.providers.base import GenerationRequest
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud._common import (
    LOCAL_URL_HOSTS,  # noqa: F401  # shared constant, used by _seedance_image_url in _common
    SEED_MAX_INT64,
    ImageSizePolicy,
    ImageSlot,
    ModelEntry,
)
from app.providers.ucloud._common import (
    coerce_bool as _bool_param,
)
from app.providers.ucloud._common import (
    prefer_public_asset_url as _seedance_image_url,
)

SEEDANCE_REFERENCE_VIDEO_MODELS = frozenset(
    {
        "doubao-seedance-2-0-260128",
        "doubao-seedance-2-0-r2v",
    }
)
SEEDANCE_REFERENCE_VIDEO_MIN_PIXELS = 407696


def check_seedance_reference_video_pixels(width: int, height: int) -> RuleViolation | None:
    if width > 0 and height > 0 and width * height >= SEEDANCE_REFERENCE_VIDEO_MIN_PIXELS:
        return None
    return RuleViolation(
        message=(
            "Seedance 2.0 参考视频总像素（宽×高）至少需要 407696；"
            f"当前 {width}x{height}px，共 {width * height} 像素。"
            "请上传更高分辨率的视频（如 720×1280）；输出分辨率不会改变参考视频尺寸。"
        ),
        details={
            "video_width": width,
            "video_height": height,
            "min_video_pixels": SEEDANCE_REFERENCE_VIDEO_MIN_PIXELS,
        },
    )


# slot.key → content[].role 映射。新加 slot.key 时同步加这张表。
# 上游 doc：image_url.role ∈ {first_frame, last_frame, reference_image}。
_SEEDANCE_SLOT_ROLE: dict[str, str] = {
    "image": "first_frame",
    "image_tail": "last_frame",
    "reference_image": "reference_image",
}
_SEEDANCE_PROMPT_DURATION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?P<duration>\d{1,2})\s*"
        r"(?:秒|s|sec|secs|second|seconds)\s*"
        r"(?:总时长|视频时长|片长|时长)"
    ),
    re.compile(
        r"(?:总时长|视频时长|片长|时长)\D{0,8}"
        r"(?P<duration>\d{1,2})\s*"
        r"(?:秒|s|sec|secs|second|seconds)"
    ),
    re.compile(
        r"(?:duration|length)\D{0,8}"
        r"(?P<duration>\d{1,2})\s*"
        r"(?:s|sec|secs|second|seconds)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?P<duration>\d{1,2})\s*"
        r"(?:s|sec|secs|second|seconds)\s*"
        r"(?:duration|video|clip)\b",
        re.IGNORECASE,
    ),
)


def _seedance_prompt_duration_seconds(prompt: str) -> int | None:
    for pattern in _SEEDANCE_PROMPT_DURATION_PATTERNS:
        match = pattern.search(prompt)
        if match:
            return int(match.group("duration"))
    return None


def _validate_seedance_prompt_duration(req: GenerationRequest, entry: ModelEntry) -> int:
    duration = int(req.params.get("duration", 5))
    prompt_duration = _seedance_prompt_duration_seconds(req.prompt)
    if prompt_duration is None:
        return duration

    supported = entry.supported_params.get("duration", [])
    supported_ints = {int(x) for x in supported if isinstance(x, int | str)}
    if prompt_duration != duration or (supported_ints and prompt_duration not in supported_ints):
        raise ProviderError(
            INVALID_REQUEST,
            (
                f"Seedance prompt includes an explicit {prompt_duration}s duration, "
                f"but the selected duration parameter is {duration}s. "
                "Seedance prioritizes duration instructions inside prompt text; "
                "remove or align the prompt duration before submitting."
            ),
            raw={
                "prompt_duration": prompt_duration,
                "param_duration": duration,
                "model_id": entry.logical_id,
            },
        )
    return duration


def _doubao_seedream_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """doubao-seedream-4.5 / 5.0：prompt + size + response_format + watermark。

    上游 doc default `watermark: true`（内部团队不要水印），所以必须显式写 false。
    无 n 参数（用 sequential_image_generation 出组图）。
    """
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
        "size": p.get("size", "2K"),
    }
    body.setdefault("response_format", entry.default_params.get("response_format", "url"))
    if "watermark" in entry.default_params:
        body["watermark"] = _bool_param(entry.default_params["watermark"])
    if "output_format" in p:
        body["output_format"] = p["output_format"]
    return body


def _doubao_seedream_edit_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """豆包 Seedream 4.5 / 5.0：body.images = [url, url, ...] 数组，最多 14 张。

    上游 ImageRequest 字段名是 `images`（plural array），不是 `image`。
    我之前用 `image` 单 string 是错的——UCloud 实际 doc 给的是 array(string)。

    支持 base64 data URL 与 https URL 混传。
    """
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
        "size": p.get("size", "2K"),
    }
    body.setdefault("response_format", entry.default_params.get("response_format", "url"))
    if "watermark" in entry.default_params:
        body["watermark"] = _bool_param(entry.default_params["watermark"])
    if "output_format" in p:
        body["output_format"] = p["output_format"]
    if "sequential_image_generation" in p:
        body["sequential_image_generation"] = p["sequential_image_generation"]

    if not entry.image_input_slots:
        raise ValueError("seedream edit entry must declare 1 multi-bag slot")
    slot = entry.image_input_slots[0]
    images: list[str] = []
    for i in range(slot.max_count):
        if i < len(req.input_assets):
            asset = req.input_assets[i]
            url = asset.data_url or asset.presigned_url
            if url:
                images.append(url)
    if not images:
        if slot.required:
            raise ValueError(f"seedream edit requires '{slot.key}' (at least 1 image)")
    else:
        body["images"] = images
    return body


def _seedance_content_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """字节 Seedance 1.5 / 2.0：input.content[] 数组协议（兼 t2v 与 i2v）。

    每个 content 元素 type=text|image_url|video_url|audio_url。i2v 模式下用
    image_url 对象 + role: "first_frame" / "last_frame"。Seedance 2.0 t2v
    额外支持 reference_video / reference_audio（doubao-seedance-2-0-260128 doc）。
    """
    p = req.params
    duration = _validate_seedance_prompt_duration(req, entry)
    parameters: dict[str, Any] = {
        "duration": duration,
        "resolution": p.get("resolution", "720p"),
        "watermark": _bool_param(entry.default_params.get("watermark", False)),
    }
    is_seedance_2 = entry.backend_model_id == "doubao-seedance-2-0-260128"
    if entry.kind == "image_to_video" and not is_seedance_2:
        parameters["camera_fixed"] = _bool_param(p.get("camera_fixed", False))
    if "execution_expires_after" in p:
        parameters["execution_expires_after"] = int(p["execution_expires_after"])
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    if "ratio" in p:
        parameters["ratio"] = p["ratio"]
    if "generate_audio" in p:
        parameters["generate_audio"] = _bool_param(p["generate_audio"])
    # Seedance 1.5 doc 字段（service_tier / draft）2.0 doc 未列；仅 1.5 接。
    # 2026-05-20 上游实测互斥约束:draft=true 时 service_tier 只能为 default
    # ("draft task only support service_tier default"),flex + draft 组合 400。
    # 这里 last-mile 强制:draft=true → 覆盖 service_tier=default,
    # 用户选了 flex 也不会让 generation 走 400。
    if not is_seedance_2:
        draft_value = _bool_param(p["draft"]) if "draft" in p else False
        if "draft" in p:
            parameters["draft"] = draft_value
        if "service_tier" in p:
            parameters["service_tier"] = "default" if draft_value else p["service_tier"]

    content: list[dict[str, Any]] = [{"type": "text", "text": req.prompt}]
    if entry.image_input_slots:
        # 按 slot.max_count 累计 offset，单 slot 可展开成 N 个同 role 的 image_url 项。
        # - i2v 形态：slot=(first_frame max_count=1, last_frame max_count=1) →
        #   pos=0,1，每 slot 一张图，与改前 1-to-1 行为完全等价
        # - r2v 形态：slot=(reference_image max_count=9) → pos=0..8，N 个 role=
        #   reference_image content 项；上游实测上限 9 (任意更高 → 400
        #   "expected at most 9 reference images"，见 spec 2026-05-20-doubao-
        #   使用说明 §11)，UI 强制 max_count=9 + 前端 picker upper-bound
        pos = 0
        for slot in entry.image_input_slots:
            role = _SEEDANCE_SLOT_ROLE.get(slot.key, slot.key)
            cap = max(1, slot.max_count)
            slot_image_count = 0
            for j in range(cap):
                idx = pos + j
                if idx >= len(req.input_assets):
                    break
                asset = req.input_assets[idx]
                url = _seedance_image_url(asset)
                if not url:
                    continue
                content.append(
                    {
                        "type": "image_url",
                        "image_url": {"url": url},
                        "role": role,
                    }
                )
                slot_image_count += 1
            pos += cap
            if slot.required and slot_image_count == 0:
                raise ValueError(f"{entry.logical_id} requires image slot {slot.key}")

    # Seedance 2.0 首尾帧模式与参考视频、参考音频互斥。
    _frame_roles = {"first_frame", "last_frame"}
    has_frame_slot = any(
        _SEEDANCE_SLOT_ROLE.get(s.key, s.key) in _frame_roles for s in entry.image_input_slots
    )
    if is_seedance_2 and not has_frame_slot:
        ref_video = p.get("reference_video_url")
        if ref_video:
            content.append(
                {
                    "type": "video_url",
                    "video_url": {"url": str(ref_video)},
                    "role": "reference_video",
                }
            )
        ref_audio = p.get("reference_audio_url")
        if ref_audio:
            content.append(
                {
                    "type": "audio_url",
                    "audio_url": {"url": str(ref_audio)},
                    "role": "reference_audio",
                }
            )

    return {
        "model": entry.backend_model_id,
        "input": {"content": content},
        "parameters": parameters,
    }


# ---------- ModelEntry 行 ----------

# Seedream 4.5 output contract (official docs + 2026-09-08 production minimum):
# https://docs.byteplus.com/api/接口约定
# Do not apply this version-specific policy to Seedream 5.0 without verification.
_SEEDREAM_4_5_IMAGE_SIZE_POLICY = ImageSizePolicy(
    presets=("2K", "4K"),
    min_pixels=3_686_400,
    max_pixels=16_777_216,
    min_aspect_ratio=1 / 16,
    max_aspect_ratio=16,
)

ENTRY_DOUBAO_SEEDREAM = ModelEntry(
    logical_id="doubao-seedream",
    backend_model_id="doubao-seedream-4.5",  # 注意：后端真实名带版本号
    kind="text_to_image",
    display_name="豆包 Seedream 4.5（字节）",
    description=(
        "字节 Seedream 4.5。中文 / 插画 / 角色设计友好；一次 1 张，开启「组图模式」可一次出多张。"
    ),
    supported_params={
        # doc 推荐：2048x2048 / 2304x1728 / 1728x2304 / 2560x1440 / 1440x2560 /
        # 2496x1664 / 1664x2496 / 3024x1296（总像素范围 3,686,400 ~ 16,777,216）
        "size": [
            "2K",
            "4K",
            "2048x2048",
            "2304x1728",
            "1728x2304",
            "2560x1440",
            "1440x2560",
            "2496x1664",
            "1664x2496",
            "3024x1296",
        ],
    },
    # watermark: False —— 字节系默认带水印，内部团队不要
    default_params={"size": "2K", "response_format": "url", "watermark": False},
    image_size_policy=_SEEDREAM_4_5_IMAGE_SIZE_POLICY,
    image_body_builder=_doubao_seedream_body,
)

ENTRY_DOUBAO_SEEDANCE_1_5_PRO_I2V = ModelEntry(
    logical_id="doubao-seedance-1-5-pro-i2v",
    backend_model_id="doubao-seedance-1-5-pro-251215",
    kind="image_to_video",
    display_name="豆包 Seedance 1.5 Pro (Image to Video)",
    description=(
        "字节 Seedance 1.5 Pro 图生视频。支持首尾帧过渡 + 镜头锁定（让背景稳住）；性价比首选。"
    ),
    supported_params={
        # doc: doubao-seedance-1-5-pro-251215 duration 4~12
        "duration": list(range(4, 13)),
        "resolution": ["480p", "720p", "1080p"],
        "camera_fixed": [False, True],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "service_tier": ["default", "flex"],  # doc: 1.5 专属（2.0 无）
        # doc 1.5 专属:开启样片模式生成预览视频(成本低速度快),仅 480p 输出
        "draft": [False, True],
    },
    # default_params 决定前端 chip 初始选中：doc default duration=5 / resolution=720p /
    # camera_fixed=false / ratio=adaptive / service_tier=default / draft=false / watermark=false
    default_params={
        "duration": 5,
        "resolution": "720p",
        "camera_fixed": False,
        "ratio": "adaptive",
        "service_tier": "default",
        "draft": False,
        "watermark": False,
    },
    video_submit_builder=_seedance_content_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频开头那一帧；必传。",
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
        ),
    ),
    supports_seed=True,
)

ENTRY_DOUBAO_SEEDANCE_2_0_I2V = ModelEntry(
    logical_id="doubao-seedance-2-0-i2v",
    backend_model_id="doubao-seedance-2-0-260128",
    kind="image_to_video",
    display_name="豆包 Seedance 2.0 (Image to Video)",
    description="字节 Seedance 2.0 图生视频，新一代质量。比 1.5 更精细，大图主稿首选。",
    supported_params={
        # doc: doubao-seedance-2-0-260128 duration 4~15（1.5 是 4~12，别照搬）
        "duration": list(range(4, 16)),
        "resolution": ["480p", "720p", "1080p"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "generate_audio": [False, True],
    },
    default_params={
        "duration": 5,
        "resolution": "720p",
        "ratio": "adaptive",
        "generate_audio": False,
        "watermark": False,
    },
    video_submit_builder=_seedance_content_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频开头那一帧；必传。",
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
        ),
    ),
    supports_seed=True,
    seed_max=SEED_MAX_INT64,
)

ENTRY_DOUBAO_SEEDANCE_2_0_R2V = ModelEntry(
    logical_id="doubao-seedance-2-0-r2v",
    backend_model_id="doubao-seedance-2-0-260128",
    kind="image_to_video",
    display_name="豆包 Seedance 2.0（参考图）",
    description=(
        "字节 Seedance 2.0 多参考图。1 - 9 张图作风格 / 角色 / 场景指引，配合文字生成视频。"
        "与首尾帧模式互斥（同一次任务二选一）。"
    ),
    supported_params={
        "duration": list(range(4, 16)),
        "resolution": ["480p", "720p", "1080p"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "generate_audio": [False, True],
        # 不暴露 camera_fixed —— 上游全模式拒（与 i2v / t2v 同）
    },
    default_params={
        "duration": 5,
        "resolution": "720p",
        "ratio": "adaptive",
        "generate_audio": False,
        "watermark": False,
    },
    video_submit_builder=_seedance_content_submit,
    image_input_slots=(
        # 上游限制最多 9 张参考图。
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=True,
            description="1-9 张概念图、角色图或场景图，作为视频风格指引。",
            max_count=9,
        ),
    ),
    supports_seed=True,
    seed_max=SEED_MAX_INT64,
)

ENTRY_DOUBAO_SEEDREAM_EDIT = ModelEntry(
    logical_id="doubao-seedream-edit",
    backend_model_id="doubao-seedream-4.5",
    kind="text_to_image",
    display_name="豆包 Seedream 4.5（带参考图）",
    description="字节 Seedream 4.5 带参考图。1 - 4 张参考图按提示词编辑 / 风格化 / 融合。",
    supported_params={
        "size": ["2K", "4K", "2048x2048", "2304x1728", "1728x2304"],
    },
    default_params={"size": "2K", "response_format": "url", "watermark": False},
    image_size_policy=_SEEDREAM_4_5_IMAGE_SIZE_POLICY,
    image_body_builder=_doubao_seedream_edit_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
)

ENTRY_DOUBAO_SEEDREAM_5_0_EDIT = ModelEntry(
    logical_id="doubao-seedream-5-0-edit",
    backend_model_id="doubao-seedream-5-0-260128",
    kind="text_to_image",
    display_name="豆包 Seedream 5.0（带参考图）",
    description="字节 Seedream 5.0 带参考图，新一代质量。1 - 4 张参考图融合；比 4.5 画面更细。",
    supported_params={
        "size": ["2K", "4K", "2048x2048"],
        "output_format": ["jpeg", "png"],
    },
    default_params={"response_format": "url", "watermark": False},
    image_body_builder=_doubao_seedream_edit_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
)

ENTRY_DOUBAO_SEEDREAM_5_0 = ModelEntry(
    logical_id="doubao-seedream-5-0",
    backend_model_id="doubao-seedream-5-0-260128",
    kind="text_to_image",
    display_name="豆包 Seedream 5.0",
    description="字节 Seedream 5.0，新一代质量。比 4.5 画面更精细；中文友好。",
    supported_params={
        "size": ["2K", "4K", "2048x2048", "2304x1728", "1728x2304"],
        # 仅 5.0 支持 output_format
        "output_format": ["jpeg", "png"],
    },
    default_params={"response_format": "url", "watermark": False},
    image_body_builder=_doubao_seedream_body,
)

ENTRY_DOUBAO_SEEDANCE_1_5_PRO_T2V = ModelEntry(
    logical_id="doubao-seedance-1-5-pro-251215",
    backend_model_id="doubao-seedance-1-5-pro-251215",
    kind="text_to_video",
    display_name="豆包 Seedance 1.5 Pro",
    description=(
        "字节 Seedance 1.5 Pro 文生视频。样片模式可快速预览（成本低）；可加同步音频。性价比首选。"
    ),
    supported_params={
        # doc: doubao-seedance-1-5-pro-251215 duration 4~12
        "duration": list(range(4, 13)),
        "resolution": ["480p", "720p", "1080p"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "generate_audio": [False, True],
        "service_tier": ["default", "flex"],  # doc: 1.5 专属（2.0 无）
        "draft": [False, True],
    },
    default_params={
        "duration": 5,
        "resolution": "720p",
        "ratio": "adaptive",
        "generate_audio": False,
        "service_tier": "default",
        "draft": False,
        "watermark": False,
    },
    video_submit_builder=_seedance_content_submit,
    supports_seed=True,
)

ENTRY_DOUBAO_SEEDANCE_2_0_T2V = ModelEntry(
    logical_id="doubao-seedance-2-0-260128",
    backend_model_id="doubao-seedance-2-0-260128",
    kind="text_to_video",
    display_name="豆包 Seedance 2.0",
    description="字节 Seedance 2.0 文生视频，新一代质量。比 1.5 画面更精细。",
    supported_params={
        # doc: doubao-seedance-2-0-260128 duration 4~15（1.5 是 4~12，别照搬）
        "duration": list(range(4, 16)),
        "resolution": ["480p", "720p", "1080p"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "generate_audio": [False, True],
    },
    default_params={
        "duration": 5,
        "resolution": "720p",
        "ratio": "adaptive",
        "generate_audio": False,
        "watermark": False,
    },
    video_submit_builder=_seedance_content_submit,
    supports_seed=True,
    seed_max=SEED_MAX_INT64,
)
