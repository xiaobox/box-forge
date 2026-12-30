"""画布节点的生成请求组装（计划 C11 / D2）：与生成页的组装逐条对应（画布子集：无对口型、无参考音频、
无克隆音色、无本地地址拦截），前后端用 tests/fixtures/canvas_request_contract.json 对拍。

前端对应（box-forge-web/src）：features/text-to-video/hooks/useT2VForm.ts::buildT2VPayload、
features/text-to-image/hooks/useT2IForm.ts 的 submitGuard + buildSubmitPayload、
features/text-to-speech/hooks/useTtsForm.ts 的 buildSubmitPayload。

输入的 params 已经过 app.canvas.params 的补默认与归一；这里只按模型把提交参数拼出来。
错误返回与生成页一字不差的中文字符串（运行前检查按 request_invalid 给用户看）。
去空白、转数字、判有限数、正则都按前端 JS 的语义写（String.prototype.trim、Number()、
Number.isFinite、`\\s` / `\\b` / `i`），同一份节点配置两边才会得出同一份提交。
"""

from __future__ import annotations

import math
import re
import string
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field
from typing import Any

from app.canvas.model_catalog import (
    TAIL_SLOT_KEYS,
    image_capacity,
    input_slots,
    is_ref_media_url_model,
    slot_capacity,
)
from app.canvas.params import MULTI_SHOT_MAX, normalize_params, param_text, voice_request_params
from app.providers.base import GenerationRequest, InputAsset
from app.providers.ucloud import get_by_logical_id
from app.providers.ucloud._common import parse_seed_value
from app.providers.ucloud.doubao import (
    SEEDANCE_REFERENCE_VIDEO_MIN_PIXELS,
    SEEDANCE_REFERENCE_VIDEO_MODELS,
)
from app.providers.ucloud.gpt_image import is_gpt_image_2_death_combo
from app.providers.ucloud.kling import (
    KLING_O3_MULTI_PROMPT_MAX_LENGTH,
    KLING_O3_MULTI_SHOT_PLACEHOLDER,
)
from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_IDS, validate_qwen_image_3_request

NIL_ASSET_ID_STR = "00000000-0000-0000-0000-000000000000"
MULTI_SHOT_MIN = 1
MULTI_SHOT_PROMPT_MAX = KLING_O3_MULTI_PROMPT_MAX_LENGTH
MULTI_SHOT_PLACEHOLDER = KLING_O3_MULTI_SHOT_PLACEHOLDER
# 前端 text-to-image/lib/modelPolicy.ts GPT_IMAGE_2_DEATH_COMBO_MESSAGE（对照表锁定一致）
GPT_IMAGE_2_DEATH_COMBO_MESSAGE = "1024×1024 + 高画质这个组合不可用，请换一个分辨率或降一档画质"

# JS 的空白（WhiteSpace + LineTerminator）：String.prototype.trim 与正则 \s 用的是同一组
_JS_SPACE = (
    "\t\n\v\f\r \u00a0\u1680"
    + "".join(chr(c) for c in range(0x2000, 0x200B))
    + "\u2028\u2029\u202f\u205f\u3000\ufeff"
)
_S = "[" + "".join(f"\\u{ord(c):04x}" for c in _JS_SPACE) + "]"
_W = "A-Za-z0-9_"  # 非 u 模式下 JS 的 \w；\b 写成对它的前后断言
_UNIT = "(?:秒|s|sec|secs|second|seconds)"
_EN_UNIT = "(?:s|sec|secs|second|seconds)"
_LABEL = "(?:总时长|视频时长|片长|时长)"
# 前端 useT2VForm SEEDANCE_PROMPT_DURATION_PATTERNS。前端带 i 标志（非 u 模式只让 ASCII 字母
# 互认大小写）；这里先把提示词里的 ASCII 大写字母转小写再按小写匹配，免得 Python 的 Unicode
# 大小写把长 s（U+017F）、开尔文符号（U+212A）也认成 s / k
_SEEDANCE_PROMPT_DURATION_PATTERNS = (
    re.compile(rf"(?P<duration>[0-9]{{1,2}}){_S}*{_UNIT}{_S}*{_LABEL}"),
    re.compile(rf"{_LABEL}[^0-9]{{0,8}}(?P<duration>[0-9]{{1,2}}){_S}*{_UNIT}"),
    re.compile(
        rf"(?:duration|length)[^0-9]{{0,8}}(?P<duration>[0-9]{{1,2}}){_S}*{_EN_UNIT}(?![{_W}])"
    ),
    re.compile(
        rf"(?<![{_W}])(?P<duration>[0-9]{{1,2}}){_S}*{_EN_UNIT}"
        rf"{_S}*(?:duration|video|clip)(?![{_W}])"
    ),
)
_ASCII_LOWER = str.maketrans(string.ascii_uppercase, string.ascii_lowercase)
_JS_DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")


@dataclass(frozen=True)
class CanvasRequest:
    kind: str
    model_id: str
    prompt: str
    params: dict[str, Any]
    input_asset_ids: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class VideoMedia:
    asset_id: str
    url: str
    duration: float | None
    width: int | None
    height: int | None


@dataclass(frozen=True)
class VideoRequestInput:
    prompt: str
    params: dict[str, Any]
    seed: str
    negative_prompt: str
    shots_enabled: bool
    shots: list[dict[str, Any]] = field(default_factory=list)
    input_asset_ids: list[str | None] = field(default_factory=list)
    video: VideoMedia | None = None


@dataclass(frozen=True)
class ImageRequestInput:
    prompt: str
    params: dict[str, Any]
    seed: str
    input_asset_ids: list[str | None] = field(default_factory=list)


def _js_trim(text: str) -> str:
    return text.strip(_JS_SPACE)


def _to_number(value: Any) -> float:
    """= JS Number(value)，只管 JSON 标量（null 由调用方按 ?? 先换掉）。

    字符串只认十进制写法与 Infinity：0x… 这类写法过不了参数合法性检查，到不了这里。
    """
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, int):
        try:
            return float(value)
        except OverflowError:
            return math.inf if value > 0 else -math.inf
    if isinstance(value, float):
        return value
    if not isinstance(value, str):
        return math.nan
    text = _js_trim(value)
    if not text:
        return 0.0
    if _JS_DECIMAL.fullmatch(text):
        return float(text)
    if text.lstrip("+-") == "Infinity" and len(text) - len("Infinity") <= 1:
        return -math.inf if text.startswith("-") else math.inf
    return math.nan


def _is_finite_number(value: Any) -> bool:
    """= JS Number.isFinite(value)：不做类型转换，布尔、字符串都不算数。"""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return math.isfinite(_to_number(value))


def _number_text(value: float) -> str:
    """JS 模板字符串里数字的写法（整数不带 .0，NaN 写 NaN）。"""
    return param_text(value) or ""


def slot_ordered_inputs(
    info: Mapping[str, Any],
    *,
    images: Sequence[str] = (),
    first: str | None = None,
    last: str | None = None,
    refs: Sequence[str] = (),
) -> list[str | None]:
    """按模型图片位展开成位置数组（= 生成页 inputAssetIds 的形状，空位 None）。

    images 依次填全部位置（文本 / 图片节点）；first → key 为 image 的位；last → 尾帧位
    （image_tail / last_frame）；refs → reference_image 位。放不下的截掉（运行前检查已拦）。
    """
    slots = input_slots(info, "image_input_slots")
    out: list[str | None] = [None] * sum(slot_capacity(s) for s in slots)
    queue = list(images)
    offset = 0
    for slot in slots:
        count = slot_capacity(slot)
        key = slot.get("key")
        if key == "image" and first is not None:
            out[offset] = first
        elif key in TAIL_SLOT_KEYS and last is not None:
            out[offset] = last
        elif key == "reference_image":
            for j, ref in enumerate(list(refs)[:count]):
                out[offset + j] = ref
        for j in range(count):
            if not queue:
                break
            if out[offset + j] is None:
                out[offset + j] = queue.pop(0)
        offset += count
    return out


def _has_reference(asset_id: str | None) -> bool:
    value = _js_trim(asset_id) if asset_id is not None else ""
    return bool(value) and value != NIL_ASSET_ID_STR


def _required_reference_media_error(
    info: Mapping[str, Any], ids: Sequence[str | None], video: VideoMedia | None
) -> str | None:
    if info.get("requires_reference_media") is not True:
        return None
    has_image = any(_has_reference(i) for i in list(ids)[: image_capacity(info)])
    has_video = (
        bool(input_slots(info, "video_input_slots"))
        and video is not None
        and _has_reference(video.asset_id)
    )
    return None if has_image or has_video else "请至少提供 1 张参考图或 1 段参考视频"


def _utf16_units(text: str) -> str:
    """把码位 ≥ 0x10000 的字符拆成一对代理码位：前端正则不带 u 标志，按 UTF-16 码元计数
    （一个 emoji 占两个，`\\D{0,8}` 只放得下四个）。"""
    out: list[str] = []
    for char in text:
        code = ord(char)
        if code < 0x10000:
            out.append(char)
        else:
            code -= 0x10000
            out.append(chr(0xD800 + (code >> 10)) + chr(0xDC00 + (code & 0x3FF)))
    return "".join(out)


def _prompt_duration(prompt: str) -> int | None:
    lowered = _utf16_units(prompt).translate(_ASCII_LOWER)
    for pattern in _SEEDANCE_PROMPT_DURATION_PATTERNS:
        match = pattern.search(lowered)
        if match:
            return int(match.group("duration"))
    return None


def _duration_value(params: Mapping[str, Any], fallback: Any) -> float:
    """= Number(params.duration ?? fallback)。"""
    value = params.get("duration")
    return _to_number(fallback if value is None else value)


def _seedance_prompt_duration_error(
    prompt: str, params: Mapping[str, Any], info: Mapping[str, Any]
) -> str | None:
    if not str(info.get("model_id") or "").startswith("doubao-seedance-"):
        return None
    prompt_duration = _prompt_duration(prompt)
    if prompt_duration is None:
        return None
    default = (info.get("default_params") or {}).get("duration")
    param_duration = _duration_value(params, 5 if default is None else default)
    options = (info.get("supported_params") or {}).get("duration") or []
    supported = [_to_number(v) for v in options]
    if prompt_duration == param_duration and (not supported or prompt_duration in supported):
        return None
    return (
        f"提示词里的 {prompt_duration} 秒会被 Seedance 优先当成视频时长，当前参数是 "
        f"{_number_text(param_duration)} 秒；请删掉或改一致后再提交"
    )


def _reference_video_dimension_error(model_id: str, video: VideoMedia) -> str | None:
    if model_id not in SEEDANCE_REFERENCE_VIDEO_MODELS:
        return None
    if not video.width or not video.height:
        return "参考视频尺寸无法识别，请重新上传有效的视频后再生成。"
    pixels = video.width * video.height
    if pixels < SEEDANCE_REFERENCE_VIDEO_MIN_PIXELS:
        return (
            f"参考视频总像素须 ≥ {SEEDANCE_REFERENCE_VIDEO_MIN_PIXELS}（当前 "
            f"{video.width}×{video.height} = {pixels}）；请换用更高分辨率的视频。"
        )
    return None


def _multi_shot_error(
    shots: Sequence[Mapping[str, Any]], params: Mapping[str, Any], video: VideoMedia | None
) -> str | None:
    if len(shots) < MULTI_SHOT_MIN or len(shots) > MULTI_SHOT_MAX:
        return f"分镜数 {len(shots)} 超出范围（应 {MULTI_SHOT_MIN}-{MULTI_SHOT_MAX}）"
    for i, shot in enumerate(shots):
        text = _js_trim(str(shot.get("prompt") or ""))
        if not text:
            return f"第 {i + 1} 个分镜内容为空"
        if len(text) > MULTI_SHOT_PROMPT_MAX:
            return f"第 {i + 1} 个分镜超过 {MULTI_SHOT_PROMPT_MAX} 字（当前 {len(text)} 字）"
        duration = shot.get("duration")
        if not _is_finite_number(duration) or _to_number(duration) < 1:
            return f"第 {i + 1} 个分镜时长须 ≥ 1 秒"
    total = _duration_value(params, 5)
    shots_total = 0.0
    for shot in shots:  # 逐个相加（= JS reduce），不用 sum()：3.12 起它对浮点做补偿求和
        shots_total += _to_number(shot.get("duration") or 0)
    if shots_total != total:
        return (
            f"各镜头时长之和 {_number_text(shots_total)} 秒，"
            f"需要等于总时长 {_number_text(total)} 秒"
        )
    if video is not None:
        return "多镜头自定义与参考视频不能同时用，请关掉其一"
    return None


def _tail_frame_position(info: Mapping[str, Any]) -> int:
    """可灵 O 系尾帧在展开后的位置；前端这一段只认 image_tail（不是 TAIL_SLOT_KEYS）。"""
    offset = 0
    for slot in input_slots(info, "image_input_slots"):
        if slot.get("key") == "image_tail":
            return offset
        offset += slot_capacity(slot)
    return -1


def _video_list_params(
    info: Mapping[str, Any],
    inp: VideoRequestInput,
    video: VideoMedia,
    *,
    refer_type: str,
    is_kling_base: bool,
) -> dict[str, Any] | str:
    """有视频位的模型带了视频（编辑模型之外）：video_list 与 video_asset_id。"""
    if not str(info["model_id"]).startswith("Kling-O"):
        return {"video_list": [{"video_url": video.url}], "video_asset_id": video.asset_id}
    if not is_kling_base:
        duration = _duration_value(inp.params, 5)
        if duration > 10:
            return f"参考视频时长上限 10 秒,当前选了 {_number_text(duration)} 秒,请改小"
        ids = inp.input_asset_ids
        tail = _tail_frame_position(info)
        if 0 <= tail < len(ids) and ids[tail]:
            return "参考视频暂不支持尾帧，请移除尾帧后提交"
        image_count = sum(1 for i in ids if i)
        if image_count > 4:
            return f"参考视频时参考图最多 4 张,当前 {image_count} 张,请删减"
    item: dict[str, str] = {"video_url": video.url, "refer_type": refer_type}
    keep = inp.params.get("keep_original_sound")
    if isinstance(keep, str) and keep:
        item["keep_original_sound"] = keep
    return {"sound": "off", "video_list": [item], "video_asset_id": video.asset_id}


def build_video_request(info: Mapping[str, Any], inp: VideoRequestInput) -> CanvasRequest | str:
    error = _required_reference_media_error(info, inp.input_asset_ids, inp.video)
    if error:
        return error
    video = inp.video if inp.video is not None and inp.video.asset_id else None
    multi = info.get("supports_multi_shot") is True and inp.shots_enabled
    if multi:
        error = _multi_shot_error(inp.shots, inp.params, video)
        if error:
            return error
    video_slots = input_slots(info, "video_input_slots")
    raw_refer_type = inp.params.get("refer_type")
    refer_type = "feature" if raw_refer_type is None else (param_text(raw_refer_type) or "")
    is_edit_model = any(s.get("required") for s in video_slots)
    is_kling_base = (
        bool(video_slots) and video is not None and refer_type == "base" and not is_edit_model
    )
    model_id = str(info["model_id"])
    submit: dict[str, Any] = dict(inp.params)
    if info.get("supports_negative_prompt") is True:
        negative = _js_trim(inp.negative_prompt)
        limit = int(info.get("negative_prompt_max_length") or 0)
        if len(negative) > limit:
            return f"反向提示词超过 {limit} 字（当前 {len(negative)} 字）"
        if negative:
            submit["negative_prompt"] = negative
    if info.get("supports_seed") is True:
        seed = _js_trim(inp.seed)
        if seed:
            submit["seed"] = seed
    error = _seedance_prompt_duration_error(inp.prompt, submit, info)
    if error:
        return error
    if multi:
        submit["multi_shot"] = True
        submit["shot_type"] = "customize"
        submit["multi_prompt"] = [
            {
                "index": i + 1,
                "prompt": _js_trim(str(s.get("prompt") or "")),
                "duration": param_text(s.get("duration")),
            }
            for i, s in enumerate(inp.shots)
        ]
    if is_edit_model:
        if video is None:
            return "请选择一段要修改的视频"
        if video.duration is None:
            return "视频时长读取中，稍等片刻再提交"
        if video.duration < 2:
            return "这段视频不足 2 秒，编辑模型需要 2-10 秒的片段"
        if video.duration > 10:
            return "这段视频超过 10 秒，编辑模型暂时只吃 10 秒内的片段"
        submit["duration"] = max(2, min(10, math.floor(video.duration)))
        submit["video_list"] = [{"video_url": video.url}]
        submit["video_asset_id"] = video.asset_id
    elif video_slots and video is not None:
        extra = _video_list_params(
            info, inp, video, refer_type=refer_type, is_kling_base=is_kling_base
        )
        if isinstance(extra, str):
            return extra
        submit.update(extra)
        if is_kling_base:
            for key in ("aspect_ratio", "duration"):
                submit.pop(key, None)
    if is_ref_media_url_model(info) and video is not None:
        error = _reference_video_dimension_error(model_id, video)
        if error:
            return error
        submit["reference_video_url"] = video.url
        submit["video_asset_id"] = video.asset_id
    prompt = MULTI_SHOT_PLACEHOLDER if multi else _js_trim(inp.prompt)
    if is_kling_base:
        final: list[str] = []
    elif len(input_slots(info, "image_input_slots")) > 1:
        final = [NIL_ASSET_ID_STR if i is None else i for i in inp.input_asset_ids]
    else:
        final = [i for i in inp.input_asset_ids if i]
    return CanvasRequest(str(info["kind"]), model_id, prompt, submit, final)


def image_request_guard(model_id: str, params: Mapping[str, Any]) -> str | None:
    if is_gpt_image_2_death_combo(model_id, dict(params)):
        return GPT_IMAGE_2_DEATH_COMBO_MESSAGE
    if model_id in QWEN_IMAGE_3_IDS:
        entry = get_by_logical_id(model_id)
        assert entry is not None
        checked = dict(params)
        try:
            if "seed" in checked:
                checked["seed"] = parse_seed_value(checked["seed"], entry)
            validate_qwen_image_3_request(
                GenerationRequest(
                    generation_id="",
                    kind="text_to_image",
                    model_id=model_id,
                    prompt="preflight",
                    params=checked,
                    input_assets=[InputAsset("reference", "reference", "image/png")]
                    if entry.allows_image_only
                    else [],
                ),
                entry,
            )
        except ValueError as exc:
            return str(exc)
    return None


def build_image_request(info: Mapping[str, Any], inp: ImageRequestInput) -> CanvasRequest | str:
    model_id = str(info["model_id"])
    error = image_request_guard(model_id, inp.params)
    if error:
        return error
    submit: dict[str, Any] = dict(inp.params)
    seed = _js_trim(inp.seed)
    if info.get("supports_seed") is True and seed:
        submit["seed"] = seed
    # 生成页只做 GPT Image 透明背景固定 png（normalizeGptImageParams）；normalize_params 另外两条
    # 规则的键（样片 / Vidu 子模型）图片模型都没有，结果相同
    submit = normalize_params(info, submit)
    ids = [i for i in inp.input_asset_ids if i]
    return CanvasRequest("text_to_image", model_id, _js_trim(inp.prompt), submit, ids)


def build_voice_request(
    info: Mapping[str, Any],
    *,
    text: str,
    voice: str | None,
    style: str | None,
    node_params: Mapping[str, Any],
) -> CanvasRequest | str:
    tts = info.get("tts")
    if tts is None:
        return "该模型不支持语音生成"
    params = voice_request_params(info, voice=voice, style=style, node_params=node_params)
    submit: dict[str, Any] = {**params, "voice_mode": "preset", "n": 1}
    method = submit.get("emo_control_method")
    if _is_finite_number(method) and method == 1:  # = 前端 === 1（不认 true、"1"）
        submit.pop("emo_control_method")
    raw_voice = submit.get("voice")
    chosen = "" if raw_voice is None else _js_trim(param_text(raw_voice) or "")
    if not chosen or not any(v.get("voice_id") == chosen for v in tts.get("voices") or []):
        return "请选择音色"
    return CanvasRequest("text_to_speech", str(info["model_id"]), _js_trim(text), submit, [])


def build_text_request(
    info: Mapping[str, Any], *, prompt: str, images: list[str], video: VideoMedia | None = None
) -> CanvasRequest:
    """文本生成：图片走 input_asset_ids；视频走视频参数通道（与视频编辑模型同一条——worker 提交前
    按 video_asset_id 现签地址，接口约定 §4.3）。
    没有视频时 params 仍是空字典：请求与加视频位之前逐字段相同。"""
    params: dict[str, Any] = {}
    if video is not None:
        params = {"video_list": [{"video_url": video.url}], "video_asset_id": video.asset_id}
    return CanvasRequest(
        "text_generation", str(info["model_id"]), _js_trim(prompt), params, list(images)
    )
