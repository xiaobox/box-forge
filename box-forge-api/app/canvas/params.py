"""画布节点参数（计划 C1）：节点存「表单值」，运行时按与生成页同一套规则补默认、归一、校验。

前端对应（box-forge-web/src）：shared/hooks/generationFormState.ts::deriveDefaultParams、
shared/generation-params/lib/normalizeParams.ts::normalizeParams、
shared/generation-params/lib/ttsVoice.ts::deriveTtsDefaultParams / applyEmoTextRequirement、
features/text-to-video/lib/modelPolicy.ts::showsViduVoiceSelect。两边的一致性由
tests/fixtures/canvas_request_contract.json 的 params / voice 段保证（Task 5 / Task 15）。
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from app.providers.ucloud import get_by_logical_id
from app.providers.ucloud._common import parse_seed_value, validate_image_size
from app.providers.ucloud.gpt_image import GPT_IMAGE_TRANSPARENT_IDS
from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_IDS, normalize_qwen_image_3_size

TEXT_EMO_WEIGHT_DEFAULT = 0.6
MULTI_SHOT_MAX = 6
_VIDU_Q3_PRO = "viduq3-pro"


def _js_number_text(value: float) -> str:
    """= ECMAScript Number::toString(10)：最短往返数字串，1e21 及以上、1e-6 以下改用指数写法。"""
    if math.isnan(value):
        return "NaN"
    if math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    if value == 0:
        return "0"
    sign = "-" if value < 0 else ""
    decimal = Decimal(repr(abs(value))).normalize()
    digits = "".join(str(d) for d in decimal.as_tuple().digits)
    k = len(digits)
    n = decimal.adjusted() + 1  # value = 0.<digits> × 10^n
    if k <= n <= 21:
        return sign + digits + "0" * (n - k)
    if 0 < n <= 21:
        return sign + digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * -n + digits
    exponent = n - 1
    mantissa = digits if k == 1 else digits[0] + "." + digits[1:]
    return f"{sign}{mantissa}e{'+' if exponent >= 0 else '-'}{abs(exponent)}"


def param_text(value: Any) -> str | None:
    """= 前端 String(value)（只对 JSON 标量）。

    参数值的比较两边都按这个字符串，不用 Python 的 ==（True == 1）。
    """
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        # 前端拿到的是 JSON.parse 后的双精度数
        try:
            return _js_number_text(float(value))
        except OverflowError:
            return "Infinity" if value > 0 else "-Infinity"
    if isinstance(value, float):
        return _js_number_text(value)
    if isinstance(value, str):
        return value
    return None


def same_value(a: Any, b: Any) -> bool:
    text = param_text(a)
    return text is not None and text == param_text(b)


def param_default(options: Sequence[Any], defaults: Mapping[str, Any], key: str) -> Any:
    explicit = defaults.get(key)
    if explicit is not None and any(same_value(o, explicit) for o in options):
        return explicit
    return options[0]


def _supported(info: Mapping[str, Any]) -> Mapping[str, Sequence[Any]]:
    raw = info.get("supported_params") or {}
    return raw if isinstance(raw, Mapping) else {}


def normalize_params(info: Mapping[str, Any], params: Mapping[str, Any]) -> dict[str, Any]:
    out = dict(params)
    model_id = info.get("model_id")
    if model_id in GPT_IMAGE_TRANSPARENT_IDS and out.get("background") == "transparent":
        out["output_format"] = "png"
    if out.get("draft") is True and out.get("service_tier") == "flex":
        out["service_tier"] = "default"
    if (
        "audio" in _supported(info)
        and out.get("vidu_model") == _VIDU_Q3_PRO
        and out.get("audio") is not True
    ):
        out["audio"] = True
    if model_id in QWEN_IMAGE_3_IDS and isinstance(out.get("size"), str):
        # Pure spelling canonicalization; invalid values still fail validation.
        out["size"] = normalize_qwen_image_3_size(out["size"])
    return out


def fill_params(info: Mapping[str, Any], params: Mapping[str, Any]) -> dict[str, Any]:
    defaults = info.get("default_params") or {}
    out: dict[str, Any] = {}
    for key, options in _supported(info).items():
        if not options:
            continue
        out[key] = params[key] if key in params else param_default(list(options), defaults, key)
    if info.get("model_id") in QWEN_IMAGE_3_IDS and "negative_prompt" in params:
        out["negative_prompt"] = params["negative_prompt"]
    return normalize_params(info, out)


def invalid_param_keys(info: Mapping[str, Any], params: Mapping[str, Any]) -> list[str]:
    bad: list[str] = []
    for key, options in _supported(info).items():
        if key == "size" and info.get("model_id") in QWEN_IMAGE_3_IDS:
            entry = get_by_logical_id(str(info["model_id"]))
            if entry is not None:
                try:
                    validate_image_size(dict(params), entry)
                except ValueError:
                    bad.append(key)
                continue
        if key in params and options and not any(same_value(params[key], o) for o in options):
            bad.append(key)
    return bad


def shows_vidu_voice(info: Mapping[str, Any], params: Mapping[str, Any]) -> bool:
    if not str(info.get("model_id") or "").startswith("Vidu/"):
        return False
    if "audio" not in _supported(info):
        return False
    if params.get("vidu_model") == _VIDU_Q3_PRO:
        return False
    return params.get("audio") is True


@dataclass(frozen=True)
class ImageFormValues:
    params: dict[str, Any]
    seed: str


@dataclass(frozen=True)
class VideoFormValues:
    params: dict[str, Any]
    seed: str
    negative_prompt: str
    shots_enabled: bool
    shots: list[dict[str, Any]] = field(default_factory=list)


def _str(value: Any) -> str:
    return value if isinstance(value, str) else ""


def image_form_values(info: Mapping[str, Any], node_params: Mapping[str, Any]) -> ImageFormValues:
    params = fill_params(info, node_params)
    if "n" in params:
        params["n"] = 1  # 画布一个节点一次只生成一张（PRD §3.2），界面也不显示张数
    seed = _str(node_params.get("seed")) if info.get("supports_seed") else ""
    if info.get("model_id") in QWEN_IMAGE_3_IDS and "seed" in node_params:
        seed = str(node_params["seed"])
    return ImageFormValues(params=params, seed=seed)


def video_form_values(info: Mapping[str, Any], node_params: Mapping[str, Any]) -> VideoFormValues:
    params = fill_params(info, node_params)
    if "refer_type" in params:
        params["refer_type"] = "feature"  # D7：可灵 v3 Omni 的参考视频在画布里固定按「参考」用
    voice_id = node_params.get("voice_id")
    if isinstance(voice_id, str) and voice_id and shows_vidu_voice(info, params):
        params["voice_id"] = voice_id
    multi = bool(info.get("supports_multi_shot"))
    raw_shots = node_params.get("shots") if multi else None
    shots = [
        {"prompt": _str(s.get("prompt")), "duration": s.get("duration")}
        for s in (raw_shots if isinstance(raw_shots, list) else [])
        if isinstance(s, Mapping)
    ]
    return VideoFormValues(
        params=params,
        seed=_str(node_params.get("seed")) if info.get("supports_seed") else "",
        negative_prompt=(
            _str(node_params.get("negative_prompt")) if info.get("supports_negative_prompt") else ""
        ),
        shots_enabled=multi and node_params.get("shots_enabled") is True,
        shots=shots,
    )


def seed_problem(info: Mapping[str, Any], seed: str) -> str | None:
    if not seed.strip() or not info.get("supports_seed"):
        return None
    entry = get_by_logical_id(str(info.get("model_id")))
    if entry is None:
        return None
    try:
        parse_seed_value(seed.strip(), entry)
    except ValueError as exc:
        # 生成服务的原文带参数键名「seed」，给画布用户看的说明去掉它
        return str(exc).replace("随机种子 seed ", "随机种子")
    return None


def _js_number(value: Any) -> int | float | None:
    """前端 typeof value === "number"：布尔不算数。"""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    return None


def _clamp(value: float, low: float, high: float) -> float:
    return min(high, max(low, value))


def tts_default_params(info: Mapping[str, Any]) -> dict[str, Any]:
    """= 前端 deriveTtsDefaultParams：TTS 的 supported_params 恒为空，默认值从 tts 声明来。

    类型判断照前端：数值项只收 typeof number（不收布尔），字符串项只收字符串；
    默认值为空串或 0 时按没设（前端 `dv && …`）。
    """
    tts = info.get("tts") or {}
    defaults = info.get("default_params") or {}
    out: dict[str, Any] = {}
    voices = tts.get("voices") or []
    if voices:
        dv = defaults.get("voice")
        known = dv if isinstance(dv, str) and dv else None
        hit = known is not None and any(v.get("voice_id") == known for v in voices)
        out["voice"] = known if hit else voices[0].get("voice_id")
    for key, range_key, fallback in (
        ("speed", "speed_range", 1),
        ("vol", "vol_range", 1),
        ("pitch", "pitch_range", 0),
    ):
        rng = tts.get(range_key)
        if rng:
            number = _js_number(defaults.get(key))
            out[key] = _clamp(fallback if number is None else number, rng[0], rng[1])
    options = tts.get("formats") or []
    if options:
        dv = defaults.get("format")
        out["format"] = dv if isinstance(dv, str) and dv and dv in options else options[0]
    for key, list_key in (("sample_rate", "sample_rates"), ("bitrate", "bitrates")):
        options = tts.get(list_key) or []
        if options:
            number = _js_number(defaults.get(key))
            out[key] = number if number and number in options else options[0]
    return out


def voice_request_params(
    info: Mapping[str, Any], *, voice: str | None, style: str | None, node_params: Mapping[str, Any]
) -> dict[str, Any]:
    """画布语音节点的提交参数（不含 voice_mode / n，由请求组装补）：与语音页画布子集同一结果。

    节点的语速只在模型有语速范围时生效、语言键只认本模型的 language_param（且声明了语言）——
    与画布语音参数只在这两种情况下显示对应控件一致；换模型留下的键不提交（C1）。两者的值还须是
    JSON 标量（= 前端 isScalar），节点里写进来的 null / 列表 / 对象不提交，回落默认值。
    """
    tts = info.get("tts") or {}
    params = tts_default_params(info)
    speed = node_params.get("speed")
    if tts.get("speed_range") and param_text(speed) is not None:
        params["speed"] = speed
    language_key = tts.get("language_param") or ""
    language = node_params.get(language_key) if language_key else None
    if language_key and tts.get("languages") and param_text(language) is not None:
        params[language_key] = language
    if voice:
        params["voice"] = voice
    text = style or ""
    if tts.get("emotions"):
        if text:
            params["emotion"] = text
    elif tts.get("supports_emotion_control"):
        method = 3 if text.strip() else 0
        params["emo_control_method"] = method
        if method == 3 and "emo_weight" not in params:
            params["emo_weight"] = TEXT_EMO_WEIGHT_DEFAULT
        params["emo_text"] = text
    return params
