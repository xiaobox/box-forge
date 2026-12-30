"""画布模型目录（spec §6.4，计划 C3 / D6）：系列表、模式分类器、按用户过滤、节点模型解析。

输入一律是「模型信息字典」（/api/v1/models 同一份：注册表条目经 to_model_info 生成，dev 的
mock 模型同形），请求组装、运行前检查、状态投影都读这一份，不直接碰 ModelEntry。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from collections.abc import Set as AbstractSet
from dataclasses import dataclass
from typing import Any, Literal

from app.providers.ucloud import get_by_logical_id
from app.providers.ucloud.kling import (
    KLING_O3_REFERENCE_VIDEO_MAX_SECONDS,
    KLING_O3_REFERENCE_VIDEO_MIN_SECONDS,
)
from app.schemas.canvas_runs import (
    CanvasImageSeriesOut,
    CanvasModelCatalogOut,
    CanvasTextModelOut,
    CanvasVideoModeOut,
    CanvasVideoSeriesOut,
    CanvasVoiceModelOut,
)
from app.services.asset_service import MAX_REFERENCE_VIDEO_SECONDS, MIN_REFERENCE_VIDEO_SECONDS

Medium = Literal["image", "video"]
MODE_ORDER: tuple[str, ...] = ("t2v", "first", "first_last", "reference", "edit")
MODE_LABEL: dict[str, str] = {
    "t2v": "文生视频",
    "first": "首帧",
    "first_last": "首尾帧",
    "reference": "参考图",
    "edit": "视频编辑",
}
DEFAULT_TEXT_MODEL = "qwen3.7-plus"
TAIL_SLOT_KEYS = frozenset({"image_tail", "last_frame"})  # 尾帧位的键（各家叫法不同）
_VIDEO_KINDS = frozenset({"text_to_video", "image_to_video"})

# 视频输入的时长约束（秒，闭区间）。登记的是有单独依据的模型；没登记的按生成页参考视频上传的
# 3–10 秒拦：生成页的参考视频都经过这道上传门，画布上传（purpose=canvas）不套它
# （p2-notes P1 Task 25），运行前不按同一口径拦，画布就成了把长视频送给上游的绕过口
# （上游是截断、报错还是照收未实证）
DEFAULT_VIDEO_INPUT_SECONDS: tuple[float, float] = (
    MIN_REFERENCE_VIDEO_SECONDS,
    MAX_REFERENCE_VIDEO_SECONDS,
)
VIDEO_INPUT_SECONDS: dict[str, tuple[float, float]] = {
    # app/providers/ucloud/kling.py check_kling_o3_reference_video_duration（生成服务同一口径）
    "Kling-O3": (KLING_O3_REFERENCE_VIDEO_MIN_SECONDS, KLING_O3_REFERENCE_VIDEO_MAX_SECONDS),
    # spec 2026-07-23-video-edit-capability §3.1：duration 超过原片异步失败、>10s 静默截断
    "wan2.7-videoedit": (2.0, 10.0),
    # 同 spec §6.3：>10s 静默截断；生成页编辑模型统一 2–10 秒
    "gemini-omni-flash-edit": (2.0, 10.0),
}


def video_input_seconds(model_id: str) -> tuple[float, float]:
    return VIDEO_INPUT_SECONDS.get(model_id, DEFAULT_VIDEO_INPUT_SECONDS)


@dataclass(frozen=True)
class SeriesDef:
    id: str
    name: str
    medium: Medium
    models: tuple[str, ...]


# 界面上的「一个模型」= 一个系列（spec §6.4 系列表）。同一系列里每种模式只能由一个具体模型提供
# （单测校验）；未登记的可用模型各自成一个系列（id = 具体模型 id）。
# 新接模型要归入已有系列时在这里登记。
SERIES: tuple[SeriesDef, ...] = (
    SeriesDef(
        "seedance-2.0",
        "豆包 Seedance 2.0",
        "video",
        ("doubao-seedance-2-0-260128", "doubao-seedance-2-0-i2v", "doubao-seedance-2-0-r2v"),
    ),
    SeriesDef(
        "seedance-1.5-pro",
        "豆包 Seedance 1.5 Pro",
        "video",
        ("doubao-seedance-1-5-pro-251215", "doubao-seedance-1-5-pro-i2v"),
    ),
    SeriesDef("wan-3.0", "万相 3.0", "video", ("wan3.0-t2v", "wan3.0-i2v", "wan3.0-r2v")),
    SeriesDef(
        "wan-2.7",
        "万相 2.7",
        "video",
        ("wan2.7-t2v", "wan2.7-i2v", "wan2.7-r2v", "wan2.7-videoedit"),
    ),
    SeriesDef("wan-2.6", "万相 2.6", "video", ("Wan-AI/Wan2.6-T2V", "Wan-AI/Wan2.6-I2V")),
    SeriesDef("wan-2.5", "万相 2.5", "video", ("Wan-AI/Wan2.5-T2V", "Wan-AI/Wan2.5-I2V")),
    SeriesDef("hailuo-h3-max", "海螺 H3 Max", "video", ("MiniMax-H3-Max", "MiniMax-H3-Max-I2V")),
    SeriesDef("hailuo-h3", "海螺 H3", "video", ("MiniMax-H3", "MiniMax-H3-I2V", "MiniMax-H3-R2V")),
    SeriesDef(
        "hailuo-2.3", "海螺 2.3", "video", ("MiniMax-Hailuo-2.3-T2V", "MiniMax-Hailuo-2.3-I2V")
    ),
    SeriesDef("kling-v3", "可灵 v3", "video", ("kling-v3", "kling-v3-i2v")),
    SeriesDef("kling-v2.6", "可灵 v2.6", "video", ("Kling-v2.6-T2V", "Kling-v2.6-I2V")),
    SeriesDef("kling-o1", "可灵 O1", "video", ("Kling-O1", "Kling-O1-I2V")),
    SeriesDef("veo-3.1", "Veo 3.1", "video", ("veo-3.1-generate-001", "veo-3.1-i2v")),
    SeriesDef(
        "vidu", "Vidu", "video", ("Vidu/Text2Video", "Vidu/ImageToVideo", "Vidu/StartEnd2Video")
    ),
    SeriesDef(
        "happyhorse-1.0", "Happy Horse 1.0", "video", ("HappyHorse-1.0/T2V", "HappyHorse-1.0/I2V")
    ),
    SeriesDef("gpt-image-2", "GPT Image 2", "image", ("gpt-image-2", "gpt-image-2-edit")),
    SeriesDef(
        "gpt-image-2.5-flare",
        "GPT Image 2.5 Flare",
        "image",
        ("gpt-image-2.5-flare", "gpt-image-2.5-flare-edit"),
    ),
    SeriesDef(
        "gpt-image-2.5-sunburst",
        "GPT Image 2.5 Sunburst",
        "image",
        ("gpt-image-2.5-sunburst", "gpt-image-2.5-sunburst-edit"),
    ),
    SeriesDef("gpt-image-1.5", "GPT Image 1.5", "image", ("gpt-image-1.5", "gpt-image-1.5-edit")),
    SeriesDef(
        "seedream-4.5", "豆包 Seedream 4.5", "image", ("doubao-seedream", "doubao-seedream-edit")
    ),
    SeriesDef(
        "seedream-5.0",
        "豆包 Seedream 5.0",
        "image",
        ("doubao-seedream-5-0", "doubao-seedream-5-0-edit"),
    ),
    SeriesDef(
        "gemini-3.1-flash-image",
        "Gemini 3.1 Flash Image",
        "image",
        ("gemini-3.1-flash-image-preview", "gemini-3.1-flash-image-preview-edit"),
    ),
    SeriesDef(
        "gemini-3-pro-image",
        "Gemini 3 Pro Image",
        "image",
        ("gemini-3-pro-image", "gemini-3-pro-image-edit"),
    ),
    SeriesDef(
        "qwen-image-3.0", "Qwen Image 3.0", "image", ("qwen-image-3.0", "qwen-image-3.0-edit")
    ),
    SeriesDef(
        "qwen-image-3.0-pro",
        "Qwen Image 3.0 Pro",
        "image",
        ("qwen-image-3.0-pro", "qwen-image-3.0-pro-edit"),
    ),
    SeriesDef("qwen-image", "通义千问图像", "image", ("Qwen/Qwen-Image", "Qwen/Qwen-Image-Edit")),
    SeriesDef("flux-2-pro", "Flux 2 Pro", "image", ("flux-2-pro", "flux-2-pro-multi")),
    SeriesDef("flux-pro-1.1", "Flux Pro 1.1", "image", ("flux-pro-1.1", "flux-pro-1.1-edit")),
    SeriesDef("wan-2.7-image", "万相 2.7 图像", "image", ("wan2.7-image", "wan2.7-image-edit")),
    SeriesDef(
        "wan-2.7-image-pro",
        "万相 2.7 图像 Pro",
        "image",
        ("wan2.7-image-pro", "wan2.7-image-pro-edit"),
    ),
)
_SERIES_BY_ID: dict[str, SeriesDef] = {s.id: s for s in SERIES}
_SERIES_BY_MODEL: dict[str, SeriesDef] = {m: s for s in SERIES for m in s.models}


@dataclass(frozen=True)
class ModeSpec:
    mode: str
    model_id: str
    min_images: int
    max_images: int
    tail_required: bool
    ref_video: bool


@dataclass(frozen=True)
class VideoSeries:
    id: str
    name: str
    modes: dict[str, ModeSpec]


@dataclass(frozen=True)
class ImageSeries:
    id: str
    name: str
    t2i: str | None
    edit: str | None
    max_images: int


@dataclass(frozen=True)
class ResolvedModel:
    model_id: str | None
    info: Mapping[str, Any] | None
    mode: ModeSpec | None
    issue: str | None
    code: str | None


def input_slots(info: Mapping[str, Any], key: str) -> list[Mapping[str, Any]]:
    """模型信息里的输入位列表（image_input_slots / video_input_slots）。"""
    raw = info.get(key) or []
    return [s for s in raw if isinstance(s, Mapping)]


def slot_capacity(slot: Mapping[str, Any]) -> int:
    """一个输入位能放几张（= 生成页 Math.max(1, slot.max_count)）。"""
    return max(1, int(slot.get("max_count") or 1))


def is_ref_media_url_model(info: Mapping[str, Any]) -> bool:
    """参考视频走 params 里的地址（不是视频位）的模型。

    与前端 modelPolicy.isRefMediaUrlCompat 同一判定。
    """
    model_id = str(info.get("model_id") or "")
    if model_id == "MiniMax-H3-R2V":
        return True
    if not model_id.startswith("doubao-seedance-2-0"):
        return False
    return not any(
        s.get("key") in ("image", "image_tail") for s in input_slots(info, "image_input_slots")
    )


def classify_video_modes(info: Mapping[str, Any]) -> list[ModeSpec]:
    """按具体模型的槽位推出它支持的输入模式（D6：有尾帧位就是首尾帧，没有才是首帧）。"""
    model_id = str(info["model_id"])
    images = input_slots(info, "image_input_slots")
    videos = input_slots(info, "video_input_slots")
    if any(v.get("required") for v in videos):
        return [ModeSpec("edit", model_id, 0, 0, False, False)]
    out: list[ModeSpec] = []
    if info.get("kind") == "text_to_video":
        out.append(ModeSpec("t2v", model_id, 0, 0, False, False))
    keys = {s.get("key"): s for s in images}
    if "image" in keys:
        tail = next((s for s in images if s.get("key") in TAIL_SLOT_KEYS), None)
        if tail is None:
            out.append(ModeSpec("first", model_id, 1, 1, False, False))
        else:
            out.append(ModeSpec("first_last", model_id, 1, 2, bool(tail.get("required")), False))
    ref = keys.get("reference_image")
    if ref is not None:
        ref_video = any(not v.get("required") for v in videos) or is_ref_media_url_model(info)
        out.append(
            ModeSpec(
                "reference",
                model_id,
                1 if ref.get("required") else 0,
                slot_capacity(ref),
                False,
                ref_video,
            )
        )
    return out


def image_role(info: Mapping[str, Any]) -> Literal["t2i", "edit"]:
    return "edit" if input_slots(info, "image_input_slots") else "t2i"


def image_capacity(info: Mapping[str, Any]) -> int:
    return sum(slot_capacity(s) for s in input_slots(info, "image_input_slots"))


def _video_series(
    sid: str, name: str, model_ids: Sequence[str], infos: Mapping[str, Mapping[str, Any]]
) -> VideoSeries:
    modes: dict[str, ModeSpec] = {}
    for model_id in model_ids:
        info = infos.get(model_id)
        if info is None:
            continue
        for spec in classify_video_modes(info):
            modes.setdefault(spec.mode, spec)
    ordered = {m: modes[m] for m in MODE_ORDER if m in modes}
    return VideoSeries(sid, name, ordered)


def _image_series(
    sid: str, name: str, model_ids: Sequence[str], infos: Mapping[str, Mapping[str, Any]]
) -> ImageSeries:
    t2i: str | None = None
    edit: str | None = None
    capacity = 0
    for model_id in model_ids:
        info = infos.get(model_id)
        if info is None:
            continue
        if image_role(info) == "edit" and edit is None:
            edit, capacity = model_id, image_capacity(info)
        elif image_role(info) == "t2i" and t2i is None:
            t2i = model_id
    return ImageSeries(sid, name, t2i, edit, capacity)


def _medium_of_kind(kind: object) -> Medium | None:
    if kind in _VIDEO_KINDS:
        return "video"
    if kind == "text_to_image":
        return "image"
    return None


def _medium_of(info: Mapping[str, Any]) -> Medium | None:
    return _medium_of_kind(info.get("kind"))


def find_series(
    family_id: str | None, medium: Medium, enabled: Mapping[str, Mapping[str, Any]]
) -> VideoSeries | ImageSeries | None:
    """节点存的 family_id → 系列（只看平台已启用的模型，不看权限）。顺序：系列表 id → 系列表里的
    某个具体模型 id → 未登记的单模型系列；都不是（或媒介不对、系列里一个可用模型都没有）→ None。"""
    if not family_id:
        return None
    defn = _SERIES_BY_ID.get(family_id) or _SERIES_BY_MODEL.get(family_id)
    if defn is not None:
        if defn.medium != medium:
            return None
        if medium == "video":
            video = _video_series(defn.id, defn.name, defn.models, enabled)
            return video if video.modes else None
        image = _image_series(defn.id, defn.name, defn.models, enabled)
        return image if (image.t2i or image.edit) else None
    info = enabled.get(family_id)
    if info is None or _medium_of(info) != medium:
        return None
    name = str(info.get("display_name") or family_id)
    if medium == "video":
        video = _video_series(family_id, name, [family_id], enabled)
        return video if video.modes else None
    return _image_series(family_id, name, [family_id], enabled)


def effective_mode(series: VideoSeries, mode: str, *, has_last: bool) -> ModeSpec | None:
    """节点的模式在这个系列里落到哪个具体模式。

    D6 等价：首帧 ↔ 尾帧可选的首尾帧、尾帧为空的首尾帧 ↔ 首帧。
    """
    spec = series.modes.get(mode)
    if spec is not None:
        return spec
    if mode == "first":
        pair = series.modes.get("first_last")
        if pair is not None and not pair.tail_required:
            return pair
    if mode == "first_last" and not has_last:
        return series.modes.get("first")
    return None


def _has_image_refs(data: Mapping[str, Any], key: str) -> bool:
    refs = data.get(key)
    return isinstance(refs, list) and len(refs) > 0


def _series_model_ids(series: VideoSeries | ImageSeries) -> set[str]:
    if isinstance(series, VideoSeries):
        return {spec.model_id for spec in series.modes.values()}
    return {m for m in (series.t2i, series.edit) if m is not None}


def _incompatible_unless_no_permission(
    series: VideoSeries | ImageSeries, code: str, visible_ids: AbstractSet[str]
) -> ResolvedModel:
    """整个系列一个能用的模型都没有时先报无权：否则用户照「不兼容」改完输入又会撞上无权。"""
    if _series_model_ids(series).isdisjoint(visible_ids):
        return ResolvedModel(None, None, None, "no_permission", "model_no_permission")
    return ResolvedModel(None, None, None, "incompatible", code)


def _permitted(
    model_id: str, info: Mapping[str, Any], visible_ids: AbstractSet[str]
) -> ResolvedModel:
    if model_id not in visible_ids:
        return ResolvedModel(model_id, info, None, "no_permission", "model_no_permission")
    return ResolvedModel(model_id, info, None, None, None)


def resolve_node_model(
    node: Mapping[str, Any],
    enabled: Mapping[str, Mapping[str, Any]],
    visible_ids: AbstractSet[str],
) -> ResolvedModel:
    """生成节点当前实际会用的具体模型 + 问题：下线优先于无权，无权优先于不兼容。"""
    node_type = node.get("type")
    data = node.get("data")
    if not isinstance(data, Mapping):
        return ResolvedModel(None, None, None, None, "model_missing")
    if node_type in ("gen_text", "gen_voice"):
        model_id = data.get("model_id")
        if not isinstance(model_id, str) or not model_id:
            return ResolvedModel(None, None, None, None, "model_missing")
        info = enabled.get(model_id)
        want = "text_generation" if node_type == "gen_text" else "text_to_speech"
        if info is None or info.get("kind") != want:
            return ResolvedModel(model_id, None, None, "offline", "model_offline")
        resolved = _permitted(model_id, info, visible_ids)
        if resolved.issue is None and node_type == "gen_text":
            if _has_image_refs(data, "images") and not input_slots(info, "image_input_slots"):
                return ResolvedModel(model_id, info, None, "incompatible", "model_no_images")
            if data.get("ref_video") is not None and not input_slots(info, "video_input_slots"):
                return ResolvedModel(model_id, info, None, "incompatible", "model_no_video")
        return resolved
    family_id = data.get("family_id")
    if not isinstance(family_id, str) or not family_id:
        return ResolvedModel(None, None, None, None, "model_missing")
    if node_type == "gen_image":
        series = find_series(family_id, "image", enabled)
        if not isinstance(series, ImageSeries):
            return ResolvedModel(None, None, None, "offline", "model_offline")
        with_images = _has_image_refs(data, "images")
        chosen = series.edit if with_images else series.t2i
        if chosen is None:
            code = "model_no_images" if with_images else "model_needs_images"
            return _incompatible_unless_no_permission(series, code, visible_ids)
        return _permitted(chosen, enabled[chosen], visible_ids)
    if node_type == "gen_video":
        series = find_series(family_id, "video", enabled)
        if not isinstance(series, VideoSeries):
            return ResolvedModel(None, None, None, "offline", "model_offline")
        spec = effective_mode(series, str(data.get("mode")), has_last=data.get("last") is not None)
        if spec is None:
            return _incompatible_unless_no_permission(series, "mode_unsupported", visible_ids)
        resolved = _permitted(spec.model_id, enabled[spec.model_id], visible_ids)
        return ResolvedModel(resolved.model_id, resolved.info, spec, resolved.issue, resolved.code)
    return ResolvedModel(None, None, None, None, "model_missing")


def _series_list(
    medium: Medium,
    enabled: Mapping[str, Mapping[str, Any]],
    visible: Mapping[str, Mapping[str, Any]],
) -> list[VideoSeries | ImageSeries]:
    """先系列表（按表里顺序），再未登记的可用模型各成一个系列（按注册表顺序）；只留当前用户能用的部分。"""
    out: list[VideoSeries | ImageSeries] = []
    for defn in SERIES:
        if defn.medium != medium:
            continue
        series = (
            _video_series(defn.id, defn.name, defn.models, visible)
            if medium == "video"
            else _image_series(defn.id, defn.name, defn.models, visible)
        )
        out.append(series)
    for model_id, info in enabled.items():
        if model_id in _SERIES_BY_MODEL or _medium_of(info) != medium or model_id not in visible:
            continue
        name = str(info.get("display_name") or model_id)
        out.append(
            _video_series(model_id, name, [model_id], visible)
            if medium == "video"
            else _image_series(model_id, name, [model_id], visible)
        )
    return [
        s
        for s in out
        if (isinstance(s, VideoSeries) and s.modes)
        or (isinstance(s, ImageSeries) and (s.t2i or s.edit))
    ]


def build_catalog(
    enabled: Sequence[Mapping[str, Any]], visible_ids: AbstractSet[str]
) -> CanvasModelCatalogOut:
    by_id = {str(m["model_id"]): m for m in enabled}
    visible = {mid: info for mid, info in by_id.items() if mid in visible_ids}
    video = [s for s in _series_list("video", by_id, visible) if isinstance(s, VideoSeries)]
    image = [s for s in _series_list("image", by_id, visible) if isinstance(s, ImageSeries)]
    return CanvasModelCatalogOut(
        text=[
            CanvasTextModelOut(
                model_id=mid,
                name=str(info.get("display_name") or mid),
                vision=bool(input_slots(info, "image_input_slots")),
                video=bool(input_slots(info, "video_input_slots")),
                default=mid == DEFAULT_TEXT_MODEL,
            )
            for mid, info in visible.items()
            if info.get("kind") == "text_generation"
        ],
        image=[
            CanvasImageSeriesOut(
                id=s.id, name=s.name, t2i=s.t2i, edit=s.edit, max_images=s.max_images
            )
            for s in image
        ],
        video=[
            CanvasVideoSeriesOut(
                id=s.id,
                name=s.name,
                modes=[
                    CanvasVideoModeOut(
                        mode=spec.mode,
                        model_id=spec.model_id,
                        min_images=spec.min_images,
                        max_images=spec.max_images,
                        tail_required=spec.tail_required,
                        ref_video=spec.ref_video,
                    )
                    for spec in s.modes.values()
                ],
            )
            for s in video
        ],
        voice=[
            CanvasVoiceModelOut(model_id=mid, name=str(info.get("display_name") or mid))
            for mid, info in visible.items()
            if info.get("kind") == "text_to_speech"
        ],
    )


def validate_series_table() -> None:
    """应用启动时校验人工维护的系列表与相关常量，写错就不启动：

    - 系列表里每个具体模型都在注册表里（可以已下线，不能是打错的 id）；
    - 同一个模型只登记进一个系列；
    - 系列的媒介与模型种类一致（图片系列只收图片模型，视频系列只收视频模型）；
    - DEFAULT_TEXT_MODEL 与 VIDEO_INPUT_SECONDS 的键都在注册表里。
    """
    problems: list[str] = []
    owner: dict[str, str] = {}
    for series in SERIES:
        for model_id in series.models:
            entry = get_by_logical_id(model_id)
            if entry is None:
                problems.append(f"series {series.id!r} references unknown model {model_id!r}")
                continue
            if model_id in owner:
                problems.append(
                    f"model {model_id!r} is in both series {owner[model_id]!r} and {series.id!r}"
                )
            else:
                owner[model_id] = series.id
            if _medium_of_kind(entry.kind) != series.medium:
                problems.append(
                    f"{series.medium} series {series.id!r} contains {entry.kind} model {model_id!r}"
                )
    for model_id in (DEFAULT_TEXT_MODEL, *VIDEO_INPUT_SECONDS):
        if get_by_logical_id(model_id) is None:
            problems.append(f"canvas model constant references unknown model {model_id!r}")
    if problems:
        raise RuntimeError("canvas series table is invalid: " + "; ".join(problems))
