"""UCloud 模型注册表的共享类型与公共 helper。

从 ucloud_models.py 拆出来；具体模型族放在 ucloud/<family>.py 里。
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any, Literal
from urllib.parse import urlparse
from uuid import UUID

from app.core.input_assets import NIL_ASSET_ID
from app.core.upload_limits import DEFAULT_IMAGE_INPUT_MIME_TYPES, MAX_IMAGE_UPLOAD_BYTES
from app.providers.base import GenerationKind, GenerationRequest

ImageBodyBuilder = Callable[[GenerationRequest, "ModelEntry"], dict[str, Any]]
VideoSubmitBuilder = Callable[[GenerationRequest, "ModelEntry"], dict[str, Any]]
TtsBodyBuilder = Callable[[GenerationRequest, "ModelEntry"], dict[str, Any]]

# dev / 内网 host：这些 host 上游 modelverse 服务器无法访问，builder 必须降级
# base64 / data_url（或直接拒绝，如视频 URL）。"minio" 兜底 docker compose 内部
# hostname。doubao / kling 等 family 共用本常量，不要再各自复制一份。
LOCAL_URL_HOSTS = frozenset({"", "localhost", "127.0.0.1", "::1", "minio"})
DEFAULT_SEED_MIN = 0
DEFAULT_SEED_MAX = 2_147_483_647
SEED_MAX_UINT32 = 4_294_967_295
SEED_MAX_INT64 = 9_223_372_036_854_775_807
REFERENCE_MEDIA_REQUIRED_MESSAGE = "请至少提供 1 张参考图或 1 段参考视频"


# ---------- 通用 builder（fallback）----------


def _generic_image_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    body: dict[str, Any] = {"model": entry.backend_model_id, "prompt": req.prompt}
    for k in ("n", "size", "quality", "output_format", "output_compression"):
        if k in req.params:
            body[k] = req.params[k]
    return body


def _generic_video_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    parameters = {k: v for k, v in req.params.items() if k != "n"}
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }


# ---------- ImageSlot / ModelEntry ----------


@dataclass(frozen=True)
class ImageSlot:
    """ModelEntry 的图片输入槽。Phase 5 用于 i2v；Issue 4 扩展到 image edit + multi-image。

    - `max_count == 1`：传统单图槽位。slot.key 写单 URL string，前端渲染一个独立 picker。
      用于 i2v 的「首帧 / 尾帧」这种语义不同的槽位。
    - `max_count > 1`：multi-bag 槽位。slot.key 写 URL list，前端渲染一个集合 picker
      （缩略图 strip + 一个上传按钮）。用于 Flux multi、Gemini edit 这种 N 张语义平等
      的多参考图模式——避免铺出 4 个独立的大方框。

    后端 `_apply_image_slots` / `_flux_kontext_multi_body` 按 slot.max_count 累计 offset
    从 req.input_assets 切片读取。前端 PromptForm 用同样累计规则把 inputAssetIds 切给
    每个 picker。
    """

    key: str  # 上游 body 字段名（"image" / "image_tail" / "images"）
    label: str  # 前端显示用（"参考图" / "首帧" / "尾帧"）
    required: bool
    description: str = ""  # 前端 tooltip
    max_count: int = 1  # 1 = 单图槽，>1 = multi-bag
    max_bytes: int | None = None  # None = 沿用平台上传默认上限；非空 = 上游模型硬限制
    allowed_mime_types: tuple[str, ...] = ()  # 空 = 平台默认 JPG/PNG/WebP
    min_width: int | None = None
    min_height: int | None = None
    max_width: int | None = None
    max_height: int | None = None
    min_aspect_ratio: float | None = None
    max_aspect_ratio: float | None = None


@dataclass(frozen=True)
class VideoSlot:
    """ModelEntry 的视频输入槽。当前仅 Kling-O3（kind=text_to_video，可选视频参考）使用。

    与 ImageSlot 平行；max_count=1（Kling Omni 上游 video_list 也是 ≤1）。前端按 key
    渲染独立 picker（InputVideoPicker），接受 video/mp4 / video/quicktime。
    """

    key: str  # 上游 body 字段名 / params 字典 key（如 "video_list"）
    label: str  # 前端显示（"参考视频"）
    required: bool  # Omni 是 False（视频是可选 enhancement）
    description: str = ""
    max_count: int = 1
    min_width: int | None = None
    min_height: int | None = None
    max_width: int | None = None
    max_height: int | None = None
    min_fps: float | None = None
    max_fps: float | None = None


@dataclass(frozen=True)
class TtsSoundEffect:
    """TTS 变声「声音效果器」档位（voice_modify.sound_effects 的合法值 + 中文名）。"""

    effect_id: str  # 上游 API 用的效果标识符（如 spacious_echo）
    name: str  # 中文显示名


@dataclass(frozen=True)
class TtsVoice:
    """TTS 模型的声音选项（前端 VoicePicker 消费）。"""

    voice_id: str  # 上游 API 用的 voice 标识符
    name: str  # 中文显示名
    languages: tuple[str, ...]  # ("zh","en","ja","粤语","四川话"...)
    gender: str  # "female" | "male" | "child" | "neutral"
    description: str = ""  # 前端 tooltip（可空）
    sample_text_lang: str = "zh"  # 试听短句语种键（SAMPLE_TEXTS 的 key）


@dataclass(frozen=True)
class TtsConfig:
    """text_to_speech kind 的模型能力声明块（spec 2026-07-02 §6.2）。

    TTS entry 的 supported_params 恒 {}——一切参数经本块驱动前端专属控件
    （VoicePicker / 速度 slider / 情感 chip 等）。
    """

    endpoint_style: str  # "speech_json" | "t2a_v2" | "speech_binary"
    voices: tuple[TtsVoice, ...]  # 可用声音列表
    languages: tuple[str, ...] = ()  # 支持的语言（"auto", "Chinese", "Japanese" 等）
    language_param: str = ""  # "language_type" | "language_boost"
    emotions: tuple[str, ...] = ()  # 支持的情感 (happy, sad 等；可空)
    speed_range: tuple[float, float] | None = None  # [0.5, 2.0] 等
    vol_range: tuple[float, float] | None = None  # 音量范围 (0,10]（clamp 下界 0.1）
    pitch_range: tuple[int, int] | None = None  # 音高范围
    formats: tuple[str, ...] = ()  # 输出格式
    sample_rates: tuple[int, ...] = ()  # 采样率 (Hz)
    bitrates: tuple[int, ...] = ()  # 比特率 (kbps)；可空
    supports_pause_markup: bool = False  # 是否支持 <break/> 等标记
    interjections: tuple[str, ...] = ()  # 支持的拟声词 ("laughs", "sighs" 等)
    supports_pronunciation_dict: bool = False  # 自定义发音字典
    supports_voice_mix: bool = False  # 混音（多声音混合）
    supports_voice_modify: bool = False  # 变声/修改参数
    sound_effects: tuple[TtsSoundEffect, ...] = ()  # 声音效果器档位（空=不支持）
    supports_voice_clone: bool = False  # 声音克隆
    supports_emotion_control: bool = False  # 细粒度情感控制
    # 后端内部 builder 挂点——不进 to_model_info 的 tts 块 / API schema。
    tts_body_builder: TtsBodyBuilder | None = None  # (req, entry) -> JSON body
    infer_payload_builder: TtsBodyBuilder | None = None  # IndexTTS 克隆 payload


@dataclass(frozen=True)
class PromptPolicy:
    """One independently sourced prompt boundary contract.

    ``max`` is the production submit limit enforced by box. ``unit`` is box's
    consistent frontend/backend counting convention, not a claim that every
    upstream tokenizer uses the same unit. ``limit_type`` distinguishes a
    provider hard rejection from vendor soft truncation and a deliberately
    conservative local product cap. The legacy scalar fields on
    ``ModelEntry`` remain aliases for existing API/frontend consumers.
    """

    limit_type: Literal["hard", "soft_truncate", "product_cap"]
    unit: Literal["unicode_codepoints"]
    max: int
    source: str
    verified_at: str
    endpoint: str | None = None
    note: str = ""

    def __post_init__(self) -> None:
        if self.max <= 0:
            raise ValueError("PromptPolicy.max must be positive")
        if not self.source:
            raise ValueError("PromptPolicy.source must be non-empty")
        if not self.verified_at:
            raise ValueError("PromptPolicy.verified_at must be non-empty")

    def to_dict(self) -> dict[str, str | int | None]:
        return {
            "limit_type": self.limit_type,
            "unit": self.unit,
            "max": self.max,
            "source": self.source,
            "verified_at": self.verified_at,
            "endpoint": self.endpoint,
            "note": self.note,
        }


@dataclass(frozen=True)
class ImageSizePolicy:
    """Output size aliases and custom WIDTHxHEIGHT limits; presets are not a whitelist."""

    presets: tuple[str, ...]
    min_pixels: int
    max_pixels: int
    min_aspect_ratio: float | None = None
    max_aspect_ratio: float | None = None
    dimension_separators: tuple[str, ...] = ("x",)

    def to_dict(self) -> dict[str, Any]:
        return {
            "presets": list(self.presets),
            "dimension_separators": list(self.dimension_separators),
            "min_pixels": self.min_pixels,
            "max_pixels": self.max_pixels,
            "min_aspect_ratio": self.min_aspect_ratio,
            "max_aspect_ratio": self.max_aspect_ratio,
        }


@dataclass(frozen=True)
class ModelEntry:
    # logical_id 是 API、历史作品和前端共用的稳定标识，必须全局唯一。
    # backend_model_id：上游 UCloud 网关 body 里实际用的 "model" 字段值。多个
    # logical_id 可共用同一个 backend（如 wan2.7-image / wan2.7-image-pro 都映射
    # 到同一个上游 model 名）。
    logical_id: str
    backend_model_id: str
    kind: GenerationKind  # "text_to_image" | "text_to_video" | "image_to_video"
    display_name: str
    description: str
    supported_params: dict[str, list[Any]] = field(default_factory=dict)
    default_params: dict[str, Any] = field(default_factory=dict)
    # Output dimensions, independent of input image slot limits and UI recommendations.
    max_output_images: int = 4
    allows_image_only: bool = False
    image_size_policy: ImageSizePolicy | None = None
    image_body_builder: ImageBodyBuilder | None = None
    video_submit_builder: VideoSubmitBuilder | None = None
    image_input_slots: tuple[ImageSlot, ...] = ()  # frozen → tuple
    # Each slot can be optional while at least one image OR video is mandatory.
    requires_reference_media: bool = False
    # 视频输入槽。当前仅 Kling-O3 标注；前端据此渲染 InputVideoPicker;builder 早已
    # 读 p["video_list"] 透传到上游 body.parameters.video_list（无 builder 改动）。
    video_input_slots: tuple[VideoSlot, ...] = ()
    # TTS 模型的声明式能力块（spec 2026-07-02 §6.2）。TTS entry 的 supported_params
    # 恒 {}——一切参数经本块驱动前端专属控件。
    tts_config: TtsConfig | None = None
    # OpenAI gpt-image edits 路径：走 /v1/images/edits + multipart/form-data，
    # 而非默认的 /v1/images/generations + JSON。Builder 仍输出常规 dict，
    # body["images"] 列表会被 provider 拉下来转成 multipart 文件字段。
    multipart_edit: bool = False
    # 专属端点路径（如 "/v1/flux-kontext-pro"）。非空时 Provider 直接 POST 到
    # base_url + endpoint_path（绕开默认的 /v1/images/generations OpenAI-兼容
    # 路径）。Body 由专属 builder 决定（通常不带 model 字段）。
    endpoint_path: str = ""
    # 文档支持 input.negative_prompt 的 model（如 kling-v3-omni）置 True，
    # 前端会条件渲染一个 negative_prompt textarea；builder 已读 p["negative_prompt"]
    # 透传到上游 body。supported_params 是 dict[str,list] 表达不了文本框，故走独立标志。
    supports_negative_prompt: bool = False
    # 文档支持多镜头自定义模式的 model（仅 kling-v3-omni）置 True；前端会条件渲染
    # MultiShotEditor 折叠区，1-6 镜头数组 → params.multi_shot / shot_type / multi_prompt。
    # builder 早已读 p["multi_shot"] / p["shot_type"] / p["multi_prompt"] 透传上游。
    supports_multi_shot: bool = False
    # 文档列出 seed 字段的 model（实测：未列出 seed 的 model 即使 UCloud 网关接受
    # 也不会被上游使用，详见 2026-05-20 seed audit）置 True；前端会条件渲染一个
    # seed 十进制文本输入，provider builder 最终接收校验后的 Python int。seed 不是
    # enum，无法用 supported_params 表达，故走独立标志和模型级范围。
    supports_seed: bool = False
    # seed 的模型级闭区间。默认沿用多数模型的 31-bit 非负范围；差异模型必须显式
    # 覆盖。API 以十进制字符串下发给前端，避免 JavaScript Number 丢 int64 精度。
    seed_min: int = DEFAULT_SEED_MIN
    seed_max: int = DEFAULT_SEED_MAX
    # prompt policy 是模型级真源；registry 装配时要求 MODELS 79 条全部显式绑定。
    # 两个 *_max_length 保留为兼容别名，装配时强制同步为对应 policy.max。
    prompt_policy: PromptPolicy | None = None
    negative_prompt_policy: PromptPolicy | None = None
    prompt_max_length: int = 4000
    negative_prompt_max_length: int = 4000
    # 仅供前端 UI 消费的 chip 字段(如 Kling-O3 的 refer_type / keep_original_sound,
    # 前端读它们拼 params.video_list)。default_params 里可以保留(前端读默认值),
    # 但 merge_defaults_into_params 跳过,不让它们以顶层字段泄漏到上游 parameters。
    ui_only_params: frozenset[str] = frozenset()

    def effective_image_builder(self) -> ImageBodyBuilder:
        return self.image_body_builder or _generic_image_body

    def effective_video_builder(self) -> VideoSubmitBuilder:
        return self.video_submit_builder or _generic_video_submit


def _resolved_prompt_policies(
    entry: ModelEntry,
) -> tuple[PromptPolicy | None, PromptPolicy | None]:
    """Resolve policies for both runtime entries and family ``ENTRY_*`` constants.

    The registry attaches immutable policies with ``dataclasses.replace``. Family
    modules necessarily keep their pre-assembly constants, which are still used by
    builder tests and some internal callers. For a known logical ID, resolve those
    constants back through the explicit registry instead of reviving the legacy
    scalar fallback.
    """

    if entry.prompt_policy is not None:
        return entry.prompt_policy, entry.negative_prompt_policy

    # Lazy import avoids the _common -> _registry -> family -> _common cycle at
    # module initialization. Validation/serialization happens after assembly.
    from app.providers.ucloud._registry import get_by_logical_id

    registered = get_by_logical_id(entry.logical_id)
    if registered is None:
        return None, None
    return registered.prompt_policy, registered.negative_prompt_policy


def validate_prompt_contract(req: GenerationRequest, entry: ModelEntry) -> None:
    """Validate main and negative prompts against explicit model policies.

    Python ``len(str)`` counts Unicode code points, matching the policy unit.
    This helper deliberately refuses entries without policy metadata instead of
    falling back to the legacy 4,000 scalar; registry assembly guarantees every
    production UCloud entry has one.
    """

    policy, negative_policy = _resolved_prompt_policies(entry)
    if policy is None:
        raise ValueError(f"model {entry.logical_id} is missing prompt_policy")
    # Kling-O3 multi-shot ignores the top-level prompt; only multi_prompt items
    # carry semantic text and have their own 512-code-point contract.
    prompt = (
        "" if entry.supports_multi_shot and req.params.get("multi_shot") else req.prompt.strip()
    )
    if len(prompt) > policy.max:
        raise ValueError(f"prompt must be <= {policy.max} chars")

    raw_negative = req.params.get("negative_prompt")
    if raw_negative is None:
        return
    if not isinstance(raw_negative, str):
        raise ValueError("negative_prompt must be a string")
    negative = raw_negative.strip()
    if not negative:
        return
    if not entry.supports_negative_prompt:
        raise ValueError(f"model {entry.logical_id} does not support negative_prompt")

    if negative_policy is None:
        raise ValueError(f"model {entry.logical_id} is missing negative_prompt_policy")
    if len(negative) > negative_policy.max:
        raise ValueError(f"negative_prompt must be <= {negative_policy.max} chars")


def parse_seed_value(value: object, entry: ModelEntry) -> int:
    """把外部 seed 严格解析成模型允许的整数。

    只接受 Python int 或 ASCII 十进制字符串。明确拒绝 bool / float，防 JSON
    scientific-number 已经在浏览器 Number 中丢精度后被 int() 静默截断。调用方：
    GenerationService（入库/入队前）+ merge_defaults_into_params（provider 最后防线）。
    """
    if not entry.supports_seed:
        raise ValueError("当前模型不支持随机种子 seed，请清空后重试")

    parsed: int | None = None
    if isinstance(value, int) and not isinstance(value, bool):
        parsed = value
    elif isinstance(value, str):
        text = value.strip()
        if text and text.isascii() and text.isdigit():
            # 先按位数拒绝明显越界值，再转 int。这样任意长的恶意字符串不会撞到
            # Python 的整数转换位数上限，也不会把解释器异常原文返回给 API 用户。
            canonical = text.lstrip("0") or "0"
            if len(canonical) <= len(str(entry.seed_max)):
                parsed = int(canonical)

    if parsed is None or not (entry.seed_min <= parsed <= entry.seed_max):
        raise ValueError(
            f"随机种子 seed 必须是 {entry.seed_min:,} 到 {entry.seed_max:,} 之间的整数"
        )
    return parsed


def validate_reference_media(
    params: Mapping[str, object],
    entry: ModelEntry,
    input_asset_ids: Sequence[UUID],
) -> None:
    """Check the image-or-video requirement before persisting a generation.

    Only declared image positions and nonblank video_list URLs count. Auxiliary
    audio and video_asset_id (used for reuse, not the provider payload) do not.
    """
    if not entry.requires_reference_media:
        return
    capacity = sum(max(1, slot.max_count) for slot in entry.image_input_slots)
    has_image = any(asset_id != NIL_ASSET_ID for asset_id in input_asset_ids[:capacity])
    videos = params.get("video_list")
    has_video = (
        bool(entry.video_input_slots)
        and isinstance(videos, list)
        and any(
            isinstance(item, dict)
            and isinstance(item.get("video_url"), str)
            and item["video_url"].strip()
            for item in videos
        )
    )
    if not has_image and not has_video:
        raise ValueError(REFERENCE_MEDIA_REQUIRED_MESSAGE)


def validate_image_size(params: Mapping[str, object], entry: ModelEntry) -> None:
    """Reject known invalid output dimensions without changing caller parameters.

    Shared by the API before row creation and provider last-mile validation. Models
    without an explicit policy keep their existing behavior; supported_params.size
    contains UI recommendations, not necessarily every valid custom dimension.
    """
    policy = entry.image_size_policy
    if policy is None or "size" not in params:
        return
    size = params["size"]
    if isinstance(size, str):
        if size in policy.presets:
            return
        # Bound the size text before int(): malformed or arbitrarily long input
        # must return the actionable validation error, never an integer parser error.
        max_digits = len(str(policy.max_pixels))
        separators = "|".join(re.escape(separator) for separator in policy.dimension_separators)
        pattern = rf"[1-9][0-9]*(?:{separators})[1-9][0-9]*"
        if len(size) <= 2 * max_digits + 1 and re.fullmatch(pattern, size):
            width, height = map(int, re.split(rf"(?:{separators})", size))
            pixels = width * height
            ratio = width / height
            if (
                policy.min_pixels <= pixels <= policy.max_pixels
                and (policy.min_aspect_ratio is None or ratio >= policy.min_aspect_ratio)
                and (policy.max_aspect_ratio is None or ratio <= policy.max_aspect_ratio)
            ):
                return
    presets = " / ".join(policy.presets)
    message = (
        f"{entry.display_name} 的 size 必须为 {presets}，或 WIDTHxHEIGHT 格式的正整数尺寸"
        f"（总像素 {policy.min_pixels:,}–{policy.max_pixels:,}"
    )
    if policy.min_aspect_ratio is not None:
        message += f"，宽高比至少 {policy.min_aspect_ratio:g}"
    if policy.max_aspect_ratio is not None:
        message += f"，宽高比至多 {policy.max_aspect_ratio:g}"
    raise ValueError(message + "）；请按模型支持的尺寸修改后重试")


def merge_defaults_into_params(req: GenerationRequest, entry: ModelEntry) -> GenerationRequest:
    """把 entry.default_params 作为缺省值合并进 req.params 副本（用户值优先），
    跳过 ui_only_params；返回新 request，原 request 不动。

    Provider 必须在调 builder **之前**做这次 merge——builder 是 last-mile，
    它的省略 / 删除逻辑是最终裁决，merge 不得在 builder 之后改 body。
    （Kling-O3 refer_type=base 模式刻意不发 aspect_ratio / duration，曾被
    builder 之后的 parameters.setdefault 塞回，2026-06-11 H4 反转时机修复。）
    """
    merged = {
        **{k: v for k, v in entry.default_params.items() if k not in entry.ui_only_params},
        **req.params,
    }
    validate_image_size(merged, entry)
    if "seed" in merged:
        # Provider last-mile defense：即使脏历史行或内部调用绕过 GenerationService，
        # 也不能把越界/浮点 seed 发给上游。builder 收到 Python int，JSON 序列化精确。
        merged["seed"] = parse_seed_value(merged["seed"], entry)
    return replace(req, params=merged)


# ---------- 跨族共享：单图 edit body（Qwen-Image-Edit / step1x / flux.1-dev 共用）----------


def _image_edit_single_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """通用单图 edit body：OpenAI-compatible /v1/images/generations + image 字段。

    适用：Qwen/Qwen-Image-Edit、stepfun-ai/step1x-edit。
    需要 image_input_slots = (1 个 required slot,)，slot.key 默认 "image"。

    每个模型自带不同的可选参数（size / strength / steps / guidance_scale 等），
    白名单透传——只把模型 supported_params 声明过的参数发给上游，其余字段忽略。
    """
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
    }
    # 透传 supported_params 里声明的参数（避免把不相关的字段发给上游）
    int_keys = {"n", "steps"}
    float_keys = {"strength", "guidance_scale"}
    for k in entry.supported_params:
        if k not in p:
            continue
        v = p[k]
        if k in int_keys:
            body[k] = int(v)
        elif k in float_keys:
            body[k] = float(v)
        else:
            body[k] = v
    # seed 按项目约定走 supports_seed 标志、不进 supported_params（任意 int 表达
    # 不了 enum chip），白名单循环永远透传不到——必须循环外显式接。
    if entry.supports_seed and "seed" in p:
        body["seed"] = int(p["seed"])
    if "negative_prompt" in p:
        body["negative_prompt"] = p["negative_prompt"]

    # 取第 0 张 input_asset 写入 body[slot.key]——优先 data_url（base64 inline，
    # 公网可达性脱钩），降级 presigned_url。
    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        if not req.input_assets:
            if slot.required:
                raise ValueError(
                    f"image edit model {req.model_id} requires 1 input image (slot={slot.key})"
                )
        else:
            asset = req.input_assets[0]
            body[slot.key] = asset.data_url or asset.presigned_url
    return body


# ---------- 跨族共享：i2v 通用 input slot apply ----------


def _apply_image_slots(body: dict[str, Any], req: GenerationRequest, entry: ModelEntry) -> None:
    """按 entry.image_input_slots 把 req.input_assets 的图片输入写入 body.input。

    每个 slot 占 input_assets 的 max_count 个连续位置（单图槽位 max_count=1）。
    max_count == 1 → body["input"][slot.key] = url (str)
    max_count > 1  → body["input"][slot.key] = [url, url, ...]
    必传 slot 缺失抛 ValueError；可选 slot 缺失静默跳过。
    """
    if "input" not in body:
        body["input"] = {}
    pos = 0
    for slot in entry.image_input_slots:
        urls: list[str] = []
        for j in range(slot.max_count):
            idx = pos + j
            if idx < len(req.input_assets):
                u = req.input_assets[idx].data_url or req.input_assets[idx].presigned_url
                if u:
                    urls.append(u)
        pos += slot.max_count
        if not urls:
            if slot.required:
                raise ValueError(
                    f"model {req.model_id} requires image slot '{slot.key}' "
                    f"(label={slot.label}); got {len(req.input_assets)} input_assets"
                )
            continue
        if slot.max_count == 1:
            body["input"][slot.key] = urls[0]
        else:
            body["input"][slot.key] = urls


# ---------- 公共 API（list/get/info）----------
#
# list_enabled / get_by_logical_id 在 __init__.py 里定义——它们依赖
# 装配后的 MODELS 列表，放在 _common 里会有循环 import。本模块只放纯函数。


# vendor 分类：逐字镜像前端 ProviderIcon.classifyModel（box-forge-web/.../ProviderIcon.tsx）。
# 与前端 ProviderIcon.classifyModel 同步，避免把新模型误判为模拟模型。
# kling / hailuo 用 `in`（substring）而非 startswith 是载重的：大写厂商名前缀不在词首。
def derive_vendor(logical_id: str) -> str:
    """logical_id → 小写 vendor key（与 ProviderIcon ProviderKey 一致）。

    与前端 ProviderIcon.classifyModel 同步更新，否则新模型可能被归为模拟模型。
    """
    i = logical_id.lower()
    if i.startswith("openai/") or i.startswith("gpt-"):
        return "openai"
    if i.startswith("veo") or i.startswith("gemini"):
        return "gemini"
    if i.startswith("doubao"):
        return "bytedance"
    if i.startswith(("wan-ai", "wan2", "wan3", "qwen")):
        return "alibaba"
    if "kling" in i:
        return "kuaishou"
    if i.startswith("minimax") or "hailuo" in i:
        return "minimax"
    if i.startswith("vidu"):
        return "vidu"
    if i.startswith("happyhorse"):
        return "happyhorse"
    if i.startswith("flux") or i.startswith("black-forest-labs"):
        return "flux"
    if i.startswith("stepfun"):
        return "stepfun"
    # TTS 前缀映射
    if i.startswith("speech-"):
        return "minimax"
    if i.startswith("indexteam"):
        return "indextts"
    return "mock"


# kind → 能力类型（4 类）。t2v + i2v 归并 video，关「视频」整类同时覆盖两者（spec ADR-5）。
_CAPABILITY_BY_KIND = {
    "text_to_image": "image",
    "text_to_video": "video",
    "image_to_video": "video",
    "digital_human": "digital_human",
    "text_to_speech": "audio",
    "text_generation": "text",
}


def derive_capability(kind: str) -> str:
    return _CAPABILITY_BY_KIND[kind]


def to_model_info(entry: ModelEntry) -> dict[str, Any]:
    if entry.kind in ("text_to_video", "image_to_video"):
        provider_name = "ucloud_video"
    elif entry.kind == "text_to_speech":
        provider_name = "ucloud_speech"
    elif entry.kind == "text_generation":
        # 排在 gemini- 前缀判断之前：gemini-3.8-flash 是文本模型，不是图片 provider。
        provider_name = "ucloud_chat"
    elif entry.logical_id in {
        "qwen-image-3.0",
        "qwen-image-3.0-edit",
        "qwen-image-3.0-pro",
        "qwen-image-3.0-pro-edit",
    }:
        provider_name = "ucloud_qwen_image_3"
    elif entry.logical_id.startswith("gemini-"):
        # 与 factory.build_provider_registry / main._build_registry 的分流规则一致:
        # gemini-* t2i 实际由 UCloudGeminiImageProvider 服务,元数据不失真为 ucloud_image。
        provider_name = "ucloud_gemini_image"
    else:
        provider_name = "ucloud_image"
    prompt_policy, negative_prompt_policy = _resolved_prompt_policies(entry)
    prompt_max_length = prompt_policy.max if prompt_policy else entry.prompt_max_length
    negative_prompt_max_length = (
        negative_prompt_policy.max
        if negative_prompt_policy is not None
        else entry.negative_prompt_max_length
    )

    return {
        "model_id": entry.logical_id,
        "kind": entry.kind,
        "display_name": entry.display_name,
        "description": entry.description,
        "supported_params": entry.supported_params,
        "default_params": entry.default_params,
        "max_output_images": entry.max_output_images,
        "allows_image_only": entry.allows_image_only,
        "image_size_policy": entry.image_size_policy.to_dict() if entry.image_size_policy else None,
        "requires_reference_media": entry.requires_reference_media,
        "provider_name": provider_name,
        "vendor": derive_vendor(entry.logical_id),
        "capability": derive_capability(entry.kind),
        "image_input_slots": [
            {
                "key": s.key,
                "label": s.label,
                "required": s.required,
                "description": s.description,
                "max_count": s.max_count,
                "max_bytes": s.max_bytes if s.max_bytes is not None else MAX_IMAGE_UPLOAD_BYTES,
                "max_bytes_source": "model" if s.max_bytes is not None else "platform",
                "allowed_mime_types": list(s.allowed_mime_types or DEFAULT_IMAGE_INPUT_MIME_TYPES),
                "min_width": s.min_width,
                "min_height": s.min_height,
                "max_width": s.max_width,
                "max_height": s.max_height,
                "min_aspect_ratio": s.min_aspect_ratio,
                "max_aspect_ratio": s.max_aspect_ratio,
            }
            for s in entry.image_input_slots
        ],
        "video_input_slots": [
            {
                "key": s.key,
                "label": s.label,
                "required": s.required,
                "description": s.description,
                "max_count": s.max_count,
                "min_width": s.min_width,
                "min_height": s.min_height,
                "max_width": s.max_width,
                "max_height": s.max_height,
                "min_fps": s.min_fps,
                "max_fps": s.max_fps,
            }
            for s in entry.video_input_slots
        ],
        "supports_negative_prompt": entry.supports_negative_prompt,
        "supports_multi_shot": entry.supports_multi_shot,
        "supports_seed": entry.supports_seed,
        "seed_min": str(entry.seed_min) if entry.supports_seed else None,
        "seed_max": str(entry.seed_max) if entry.supports_seed else None,
        "prompt_max_length": prompt_max_length,
        "negative_prompt_max_length": negative_prompt_max_length,
        "prompt_policy": prompt_policy.to_dict() if prompt_policy else None,
        "negative_prompt_policy": (
            negative_prompt_policy.to_dict() if negative_prompt_policy else None
        ),
        "tts": None
        if entry.tts_config is None
        else {
            "voices": [
                {
                    "voice_id": v.voice_id,
                    "name": v.name,
                    "languages": list(v.languages),
                    "gender": v.gender,
                    "description": v.description,
                }
                for v in entry.tts_config.voices
            ],
            "languages": list(entry.tts_config.languages),
            "language_param": entry.tts_config.language_param,
            "emotions": list(entry.tts_config.emotions),
            "speed_range": list(entry.tts_config.speed_range)
            if entry.tts_config.speed_range
            else None,
            "vol_range": list(entry.tts_config.vol_range) if entry.tts_config.vol_range else None,
            "pitch_range": list(entry.tts_config.pitch_range)
            if entry.tts_config.pitch_range
            else None,
            "formats": list(entry.tts_config.formats),
            "sample_rates": list(entry.tts_config.sample_rates),
            "bitrates": list(entry.tts_config.bitrates),
            "supports_pause_markup": entry.tts_config.supports_pause_markup,
            "interjections": list(entry.tts_config.interjections),
            "supports_pronunciation_dict": entry.tts_config.supports_pronunciation_dict,
            "supports_voice_mix": entry.tts_config.supports_voice_mix,
            "supports_voice_modify": entry.tts_config.supports_voice_modify,
            "sound_effects": [
                {"effect_id": e.effect_id, "name": e.name} for e in entry.tts_config.sound_effects
            ],
            "supports_voice_clone": entry.tts_config.supports_voice_clone,
            "supports_emotion_control": entry.tts_config.supports_emotion_control,
        },
    }


# ---------- 共享 helper（wan2.7 及其它多槽 model 复用）----------


def coerce_bool(value: Any) -> bool:
    """Flexibly coerce various types to boolean.

    Handles True/False, string forms ("true", "1", "yes", "on" → True;
    "false", "0", "no", "off", "" → False), and defaults to Python's bool().
    """
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"true", "1", "yes", "on"}:
            return True
        if normalized in {"false", "0", "no", "off", ""}:
            return False
    return bool(value)


def prefer_public_asset_url(asset: Any) -> str | None:
    """Prefer public presigned URLs over base64 data URLs for upstream submission.

    Production presigned URLs are publicly fetchable by UCloud. Local MinIO URLs are not,
    so dev/test still falls back to data URLs when the presigned host is localhost.
    """
    presigned = asset.presigned_url or ""
    if presigned:
        host = urlparse(presigned).hostname or ""
        if host not in LOCAL_URL_HOSTS:
            return presigned
    return asset.data_url or presigned or None
