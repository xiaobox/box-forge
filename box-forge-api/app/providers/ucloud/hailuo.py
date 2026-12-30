"""MiniMax 海螺 Hailuo 系（视频）。

t2v 走 _hailuo_23_t2v_submit；i2v 走 _hailuo_23_i2v_submit
（input.first_frame_image，**不是 image**）。

MiniMax-H3（2026-08-06）走 input.content[] 数组协议（同 Seedance 形态）：
_hailuo_h3_content_submit 三 entry 共用（t2v / 首尾帧 i2v / 多模态参考 r2v），
帧图与参考媒体上游互斥故物理隔离成三条 logical_id。
"""

from __future__ import annotations

from pathlib import PurePosixPath
from typing import Any
from urllib.parse import unquote, urlsplit

from app.core.input_assets import RuleViolation, format_seconds
from app.core.upload_limits import MAX_LARGE_IMAGE_INPUT_BYTES, MAX_MEDIUM_IMAGE_INPUT_BYTES
from app.providers.base import GenerationRequest
from app.providers.ucloud._common import (
    ImageSlot,
    ModelEntry,
    prefer_public_asset_url,
)

HAILUO_IMAGE_MIN_EDGE = 301  # Doc: 短边像素 > 300px.
HAILUO_IMAGE_MIN_ASPECT_RATIO = 2 / 5
HAILUO_IMAGE_MAX_ASPECT_RATIO = 5 / 2

H3_IMAGE_MIN_EDGE = 256  # H3 doc: 宽高均为 256～5760 px（宽高比同旧系 0.4～2.5）
H3_IMAGE_MAX_EDGE = 5760
H3_IMAGE_MODEL_IDS: frozenset[str] = frozenset(
    {"MiniMax-H3-I2V", "MiniMax-H3-R2V", "MiniMax-H3-Max-I2V"}
)
H3_REFERENCE_AUDIO_MIN_SECONDS = 2.0
H3_REFERENCE_AUDIO_MAX_SECONDS = 15.0
H3_ALLOWED_IMAGE_URL_EXTENSIONS: frozenset[str] = frozenset(
    {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
)
H3_JFIF_COMPATIBILITY_MESSAGE = (
    "这张图片是 JFIF 格式，MiniMax H3 暂不支持。请重新上传，系统会自动按 JPG 兼容处理。"
)


def check_h3_reference_audio_duration(duration: float) -> RuleViolation | None:
    """H3-R2V 参考音频 2-15 秒（含端点）。service 用 DB 缓存值快拒、worker 用 ffprobe
    探针值兜底，规则本身只看已取得的秒数。"""
    if H3_REFERENCE_AUDIO_MIN_SECONDS <= duration <= H3_REFERENCE_AUDIO_MAX_SECONDS:
        return None
    return RuleViolation(
        message=(
            "MiniMax H3 参考音频时长须在 2-15 秒之间；"
            f"当前 {format_seconds(duration)} 秒。请裁剪或更换音频后重试"
        ),
        details={
            "duration_seconds": duration,
            "min_duration_seconds": H3_REFERENCE_AUDIO_MIN_SECONDS,
            "max_duration_seconds": H3_REFERENCE_AUDIO_MAX_SECONDS,
        },
    )


# slot.key → content[].role 映射（同 doubao._SEEDANCE_SLOT_ROLE 范式）。
_H3_SLOT_ROLE: dict[str, str] = {
    "image": "first_frame",
    "image_tail": "last_frame",
    "reference_image": "reference_image",
}
_H3_T2V_FALLBACK_RATIO = "16:9"


def _validate_h3_image_extension(suffix: str) -> None:
    if suffix in H3_ALLOWED_IMAGE_URL_EXTENSIONS:
        return
    if suffix == ".jfif":
        raise ValueError(H3_JFIF_COMPATIBILITY_MESSAGE)
    raise ValueError(
        "当前图片格式与 MiniMax H3 不兼容。请重新上传 JPG、JPEG、PNG 或 WebP 图片后重试。"
    )


def validate_h3_image_storage_key_extension(storage_key: str) -> None:
    """Validate a raw object key without treating ``?``/``#`` as URL syntax."""
    _validate_h3_image_extension(PurePosixPath(storage_key).suffix.lower())


def validate_h3_image_url_extension(value: str) -> None:
    """Reject URL suffixes MiniMax H3 refuses before an upstream request.

    H3 accepts data URLs in the local fallback path, so only HTTP/object-style
    URLs are suffix-checked here. Query strings are deliberately ignored.
    """
    if value.startswith("data:"):
        return
    suffix = PurePosixPath(unquote(urlsplit(value).path)).suffix.lower()
    _validate_h3_image_extension(suffix)


def _hailuo_h3_content_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """MiniMax-H3：input.content[] 数组协议，t2v / i2v / r2v 三形态共用。

    形态由 entry 槽位决定。上游首尾帧与参考媒体互斥，各形态的 ratio 规则不同。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "resolution": p.get("resolution", "768P"),
        "duration": int(p.get("duration", 5)),
    }
    slot_roles = {_H3_SLOT_ROLE.get(s.key, s.key) for s in entry.image_input_slots}
    has_frame_slot = bool(slot_roles & {"first_frame", "last_frame"})
    if has_frame_slot:
        # 首尾帧模式由输入图决定比例，忽略历史请求中的固定比例。
        parameters["ratio"] = "adaptive"
    elif entry.kind == "text_to_video":
        # 纯文本模式必须提供非 adaptive 的比例，缺省时回退到 16:9。
        ratio = str(p.get("ratio") or _H3_T2V_FALLBACK_RATIO)
        parameters["ratio"] = _H3_T2V_FALLBACK_RATIO if ratio == "adaptive" else ratio
    elif "ratio" in p:
        # 参考模式下 ratio 可省略。
        parameters["ratio"] = p["ratio"]
    if "aigc_watermark" in entry.default_params:
        parameters["aigc_watermark"] = bool(entry.default_params["aigc_watermark"])

    content: list[dict[str, Any]] = [{"type": "text", "text": req.prompt}]
    pos = 0
    for slot in entry.image_input_slots:
        role = _H3_SLOT_ROLE.get(slot.key, slot.key)
        cap = max(1, slot.max_count)
        slot_image_count = 0
        for j in range(cap):
            idx = pos + j
            if idx >= len(req.input_assets):
                break
            # 允许图像 data URL，最小尺寸由槽位预先校验。
            url = prefer_public_asset_url(req.input_assets[idx])
            if not url:
                continue
            validate_h3_image_url_extension(url)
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

    # 仅 r2v 形态（无帧槽的 image_to_video）叠加参考视频/音频；t2v 纯文本、i2v 与
    # 参考媒体互斥。参考音频必须与参考图配合使用。
    if not has_frame_slot and entry.kind == "image_to_video":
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


def _hailuo_23_t2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """MiniMax-Hailuo-2.3 T2V：duration + resolution（**大写 P**）+ prompt_optimizer。

    aigc_watermark：doc default false；与 HappyHorse/Seedream 范式一致，
    通过 entry.default_params 显式落 false 防止上游有天改 default。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "duration": int(p.get("duration", 6)),
        "resolution": p.get("resolution", "1080P"),
    }
    if "prompt_optimizer" in p:
        parameters["prompt_optimizer"] = bool(p["prompt_optimizer"])
    if "aigc_watermark" in entry.default_params:
        parameters["aigc_watermark"] = bool(entry.default_params["aigc_watermark"])
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }


def _hailuo_23_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """MiniMax-Hailuo-2.3 I2V：input.first_frame_image（**不是 image**）+ duration + resolution。

    backend_model_id 是 'MiniMax-Hailuo-2.3'，不带 -I2V 后缀（共享 t2v）。

    可选 last_frame_image：仅 Hailuo 02 doc 列出（2.3 / 2.3-Fast 没列）；通过
    entry.image_input_slots 第二个 slot 是否存在来判断要不要支持尾帧。
    aigc_watermark：与 t2v 同范式。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "duration": int(p.get("duration", 6)),
        "resolution": p.get("resolution", "1080P"),
    }
    if "prompt_optimizer" in p:
        parameters["prompt_optimizer"] = bool(p["prompt_optimizer"])
    if "aigc_watermark" in entry.default_params:
        parameters["aigc_watermark"] = bool(entry.default_params["aigc_watermark"])
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }
    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        if req.input_assets:
            asset = req.input_assets[0]
            url = asset.data_url or asset.presigned_url  # 优先 data URL（小图直传）
            if url:
                body["input"]["first_frame_image"] = url
        if "first_frame_image" not in body["input"] and slot.required:
            raise ValueError("hailuo i2v requires first_frame_image")
        # 可选尾帧：仅当 entry 声明第二个 slot 时才接（Hailuo 02 doc 列出此能力）
        if len(entry.image_input_slots) >= 2 and len(req.input_assets) >= 2:
            asset_tail = req.input_assets[1]
            url_tail = asset_tail.data_url or asset_tail.presigned_url
            if url_tail:
                body["input"]["last_frame_image"] = url_tail
    return body


# ---------- ModelEntry 行 ----------

ENTRY_HAILUO_2_3_T2V = ModelEntry(
    logical_id="MiniMax-Hailuo-2.3-T2V",
    backend_model_id="MiniMax-Hailuo-2.3",  # 注意：后端不带 -T2V
    kind="text_to_video",
    display_name="海螺 2.3 T2V（MiniMax）",
    description=(
        "MiniMax 海螺 2.3 文生视频。物理一致性强、支持运镜指令（[推进/拉远] 等）；"
        "768p 默认，1080p 仅 6 秒。"
    ),
    supported_params={
        "duration": [6, 10],
        "resolution": ["768P", "1080P"],
        "prompt_optimizer": [True, False],
    },
    default_params={
        "duration": 6,
        "resolution": "768P",
        "prompt_optimizer": True,
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_23_t2v_submit,
)

ENTRY_HAILUO_2_3_I2V = ModelEntry(
    logical_id="MiniMax-Hailuo-2.3-I2V",
    backend_model_id="MiniMax-Hailuo-2.3",  # 真实 ID：与 t2v 共享，无 -I2V 后缀
    kind="image_to_video",
    display_name="海螺 2.3 I2V（MiniMax）",
    description="MiniMax 海螺 2.3 图生视频。物理一致性强；一张图驱动，支持运镜指令。",
    supported_params={
        "duration": [6, 10],
        "resolution": ["768P", "1080P"],
        "prompt_optimizer": [True, False],
    },
    default_params={
        "duration": 6,
        "resolution": "768P",
        "prompt_optimizer": True,
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_23_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="作为视频起手帧。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            min_width=HAILUO_IMAGE_MIN_EDGE,
            min_height=HAILUO_IMAGE_MIN_EDGE,
            min_aspect_ratio=HAILUO_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=HAILUO_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
)

ENTRY_HAILUO_02_I2V = ModelEntry(
    logical_id="MiniMax-Hailuo-02-I2V",
    backend_model_id="MiniMax-Hailuo-02",
    kind="image_to_video",
    display_name="海螺 02 I2V（MiniMax）",
    description="MiniMax 海螺 02 图生视频：首帧必传，可选尾帧让画面自然过渡。",
    supported_params={
        "duration": [6, 10],
        "resolution": ["768P", "1080P"],
        "prompt_optimizer": [True, False],
    },
    default_params={
        "duration": 6,
        "resolution": "768P",
        "prompt_optimizer": True,
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_23_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="作为视频起手帧。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            min_width=HAILUO_IMAGE_MIN_EDGE,
            min_height=HAILUO_IMAGE_MIN_EDGE,
            min_aspect_ratio=HAILUO_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=HAILUO_IMAGE_MAX_ASPECT_RATIO,
        ),
        # Hailuo 02 doc 独有：last_frame_image 可选（2.3 / 2.3-Fast doc 未列）。
        # _hailuo_23_i2v_submit 按 entry.image_input_slots 长度判断要不要接尾帧。
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            min_width=HAILUO_IMAGE_MIN_EDGE,
            min_height=HAILUO_IMAGE_MIN_EDGE,
            min_aspect_ratio=HAILUO_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=HAILUO_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
)

ENTRY_HAILUO_2_3_FAST = ModelEntry(
    logical_id="MiniMax-Hailuo-2.3-Fast",
    backend_model_id="MiniMax-Hailuo-2.3-Fast",
    kind="image_to_video",
    display_name="海螺 2.3 Fast（MiniMax）",
    description="MiniMax 海螺 2.3 的快速版图生视频。速度更快、单价更低；试稿首选。",
    supported_params={
        "duration": [6, 10],
        "resolution": ["768P", "1080P"],
        "prompt_optimizer": [True, False],
    },
    default_params={
        "duration": 6,
        "resolution": "768P",
        "prompt_optimizer": True,
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_23_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="作为视频起手帧。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            min_width=HAILUO_IMAGE_MIN_EDGE,
            min_height=HAILUO_IMAGE_MIN_EDGE,
            min_aspect_ratio=HAILUO_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=HAILUO_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
)

_H3_IMAGE_SLOT_LIMITS: dict[str, Any] = {
    # H3 doc：JPG/JPEG/PNG/WEBP/HEIC/HEIF、≤30MB、宽高 256-5760px、宽高比 0.4-2.5
    # （平台上传只收 jpeg/png/webp/bmp，HEIC/HEIF 不在平台 mime 白名单，不放开）。
    "max_bytes": MAX_LARGE_IMAGE_INPUT_BYTES,
    "min_width": H3_IMAGE_MIN_EDGE,
    "min_height": H3_IMAGE_MIN_EDGE,
    "max_width": H3_IMAGE_MAX_EDGE,
    "max_height": H3_IMAGE_MAX_EDGE,
    "min_aspect_ratio": HAILUO_IMAGE_MIN_ASPECT_RATIO,
    "max_aspect_ratio": HAILUO_IMAGE_MAX_ASPECT_RATIO,
}

ENTRY_HAILUO_H3_T2V = ModelEntry(
    logical_id="MiniMax-H3",
    backend_model_id="MiniMax-H3",
    kind="text_to_video",
    display_name="海螺 H3（MiniMax）",
    description=(
        "MiniMax 新一代 H3 多模态视频，文字直出。画面质感与运动理解升级；768P / 2K，4-15 秒。"
    ),
    supported_params={
        "duration": list(range(4, 16)),
        "resolution": ["768P", "2K"],
        # 文生视频需要明确画幅比例。
        "ratio": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    },
    default_params={
        "duration": 5,
        "resolution": "768P",
        "ratio": "16:9",
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_h3_content_submit,
)

ENTRY_HAILUO_H3_I2V = ModelEntry(
    logical_id="MiniMax-H3-I2V",
    backend_model_id="MiniMax-H3",
    kind="image_to_video",
    display_name="海螺 H3 I2V（MiniMax）",
    description=(
        "MiniMax H3 图生视频：首帧必传，可选尾帧让画面自然过渡；输出比例跟随输入图片。4-15 秒。"
    ),
    supported_params={
        # ratio 不暴露：由输入图片决定、上游按 adaptive 处理（builder 恒发 adaptive）
        "duration": list(range(4, 16)),
        "resolution": ["768P", "2K"],
    },
    default_params={
        "duration": 5,
        "resolution": "768P",
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_h3_content_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="作为视频起手帧。",
            **_H3_IMAGE_SLOT_LIMITS,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            **_H3_IMAGE_SLOT_LIMITS,
        ),
    ),
)

ENTRY_HAILUO_H3_MAX_T2V = ModelEntry(
    logical_id="MiniMax-H3-Max",
    backend_model_id="MiniMax-H3-Max",
    kind="text_to_video",
    display_name="海螺 H3 Max（MiniMax）",
    description=("MiniMax H3 Max 文生视频；480P / 768P，5-15 秒。"),
    supported_params={
        "duration": list(range(5, 16)),
        "resolution": ["480P", "768P"],
        "ratio": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    },
    default_params={
        "duration": 5,
        "resolution": "768P",
        "ratio": "16:9",
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_h3_content_submit,
)

ENTRY_HAILUO_H3_MAX_I2V = ModelEntry(
    logical_id="MiniMax-H3-Max-I2V",
    backend_model_id="MiniMax-H3-Max",
    kind="image_to_video",
    display_name="海螺 H3 Max I2V（MiniMax）",
    description=(
        "MiniMax H3 Max 图生视频：首帧必传，可选尾帧让画面自然过渡；输出比例跟随输入图片。5-15 秒。"
    ),
    supported_params={
        # 首帧与首尾帧输入均采用 adaptive。
        "duration": list(range(5, 16)),
        "resolution": ["480P", "768P"],
    },
    default_params={
        "duration": 5,
        "resolution": "768P",
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_h3_content_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="作为视频起手帧。",
            **_H3_IMAGE_SLOT_LIMITS,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            **_H3_IMAGE_SLOT_LIMITS,
        ),
    ),
)

ENTRY_HAILUO_H3_R2V = ModelEntry(
    logical_id="MiniMax-H3-R2V",
    backend_model_id="MiniMax-H3",
    kind="image_to_video",
    display_name="海螺 H3（多模态参考）",
    description=(
        "MiniMax H3 多模态参考生视频：1-9 张参考图作角色 / 风格 / 场景指引，"
        "可选参考视频与音频（复刻动作节奏或音色）。与首尾帧模式互斥。"
    ),
    supported_params={
        "duration": list(range(4, 16)),
        "resolution": ["768P", "2K"],
        "ratio": ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    },
    default_params={
        "duration": 5,
        "resolution": "768P",
        "ratio": "adaptive",
        "aigc_watermark": False,
    },
    video_submit_builder=_hailuo_h3_content_submit,
    image_input_slots=(
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=True,
            description="1-9 张概念图、角色图或场景图，作为视频内容指引。",
            max_count=9,
            **_H3_IMAGE_SLOT_LIMITS,
        ),
    ),
)

ENTRY_HAILUO_02 = ModelEntry(
    logical_id="MiniMax-Hailuo-02",
    backend_model_id="MiniMax-Hailuo-02",
    kind="text_to_video",
    display_name="海螺 02",
    description="MiniMax 海螺 02 文生视频，上一代。6 秒 768p / 1080p，10 秒仅 768p。",
    supported_params={
        "duration": [6, 10],
        "resolution": ["768P", "1080P"],
        "prompt_optimizer": [True, False],
    },
    default_params={
        "duration": 6,
        "resolution": "768P",
        "prompt_optimizer": True,
        "aigc_watermark": False,
    },
    # 显式 builder 让 silent default aigc_watermark=false 生效
    # （generic builder 不读 default_params）
    video_submit_builder=_hailuo_23_t2v_submit,
)
