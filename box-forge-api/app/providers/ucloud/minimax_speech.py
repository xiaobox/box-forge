"""MiniMax speech 系 6 款（/v1/t2a_v2，JSON 响应，output_format=url）。

音频 URL 位于 data.audio。多音色合成时清空 voice_id，只发送当前模型支持的情绪选项。
"""

from __future__ import annotations

from typing import Any

from app.providers.base import GenerationRequest
from app.providers.ucloud._common import ModelEntry, TtsConfig, TtsSoundEffect
from app.providers.ucloud.voices.minimax import MINIMAX_VOICES

# doc §language_boost 逐字抄录：40 语种 + auto（"Chinese,Yue" 是单个值，粤语方言）
_MINIMAX_LANGUAGE_BOOST = (
    "Chinese",
    "Chinese,Yue",
    "English",
    "Arabic",
    "Russian",
    "Spanish",
    "French",
    "Portuguese",
    "German",
    "Turkish",
    "Dutch",
    "Ukrainian",
    "Vietnamese",
    "Indonesian",
    "Japanese",
    "Italian",
    "Korean",
    "Thai",
    "Polish",
    "Romanian",
    "Greek",
    "Czech",
    "Finnish",
    "Hindi",
    "Bulgarian",
    "Danish",
    "Hebrew",
    "Malay",
    "Persian",
    "Slovak",
    "Swedish",
    "Croatian",
    "Filipino",
    "Hungarian",
    "Norwegian",
    "Slovenian",
    "Catalan",
    "Nynorsk",
    "Tamil",
    "Afrikaans",
    "auto",
)

_BASE_EMOTIONS = ("happy", "sad", "angry", "fearful", "disgusted", "surprised", "calm")
# 2.8 系不支持 whisper（doc）；2.6 系额外支持 whisper 低语（doc）；02 系仅基础 7 情绪。
_EMOTIONS_2_8 = (*_BASE_EMOTIONS, "fluent")
_EMOTIONS_2_6 = (*_BASE_EMOTIONS, "fluent", "whisper")

# 只有 2.8 系列支持语气词标签。
_INTERJECTIONS_28 = (
    "laughs",
    "chuckle",
    "coughs",
    "clear-throat",
    "groans",
    "breath",
    "pant",
    "inhale",
    "exhale",
    "gasps",
    "sniffs",
    "sighs",
    "snorts",
    "burps",
    "lip-smacking",
    "humming",
    "hissing",
    "emm",
    "sneezes",
)

_DEFAULT_PARAMS = {
    "speed": 1.0,
    "vol": 1.0,
    "pitch": 0,
    "format": "mp3",
    "sample_rate": 32000,
    "bitrate": 128000,
}


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def _minimax_t2a_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    p = req.params
    voice_setting: dict[str, Any] = {}
    mix = p.get("timber_weights")
    if mix:
        # 混合模式：voice_id 必须是「空串」而非省略该键——上游 t2a_v2 把
        # voice_setting.voice_id 绑定为必填键，缺键即报 status_code=2013
        # `binding: expr_path=voice_setting.voice_id, cause=missing required parameter`
        # （2026-07-03 笛卡尔积实证：缺键 FAIL / voice_id="" PASS / voice_id=真音色 PASS）。
        # doc「本参数设置为空值」= 空串，混合权重由 timber_weights 定义、voice_id 让位。
        voice_setting["voice_id"] = ""
        timber_weights = [
            {"voice_id": str(m["voice_id"]), "weight": int(_clamp(int(m["weight"]), 1, 100))}
            for m in list(mix)[:4]
        ]
    else:
        timber_weights = None
        if p.get("voice"):
            voice_setting["voice_id"] = str(p["voice"])
    if "speed" in p:
        voice_setting["speed"] = _clamp(float(p["speed"]), 0.5, 2.0)
    if "vol" in p:
        voice_setting["vol"] = _clamp(float(p["vol"]), 0.1, 10.0)
    if "pitch" in p:
        voice_setting["pitch"] = int(_clamp(int(p["pitch"]), -12, 12))
    cfg = entry.tts_config
    # 略过该模型不支持的情绪选项。
    if p.get("emotion") and cfg and p["emotion"] in cfg.emotions:
        voice_setting["emotion"] = p["emotion"]
    if "text_normalization" in p:
        voice_setting["text_normalization"] = bool(p["text_normalization"])

    audio_setting: dict[str, Any] = {}
    if p.get("format"):
        audio_setting["format"] = str(p["format"])
    if "sample_rate" in p:
        audio_setting["sample_rate"] = int(p["sample_rate"])
    if "bitrate" in p and str(p.get("format") or "mp3") == "mp3":
        audio_setting["bitrate"] = int(p["bitrate"])

    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "text": req.prompt,
        "stream": False,
        "output_format": "url",
        "aigc_watermark": False,
        # 即使 voice_setting 为空 dict 也必须显式带上（混合音色场景下 voice_id 被
        # 有意置空、且未给 speed/vol/pitch 时会得到 {}，仍是合法上游 body 形状）。
        "voice_setting": voice_setting,
    }
    if timber_weights:
        body["timber_weights"] = timber_weights
    if p.get("language_boost") and str(p["language_boost"]).lower() != "auto":
        body["language_boost"] = str(p["language_boost"])
    elif str(p.get("language_boost") or "").lower() == "auto":
        body["language_boost"] = "auto"
    tones = p.get("pronunciation_tones")
    if tones:
        body["pronunciation_dict"] = {"tone": [str(t) for t in tones]}
    vm: dict[str, Any] = {}
    for pk, uk in (
        ("voice_modify_pitch", "pitch"),
        ("voice_modify_intensity", "intensity"),
        ("voice_modify_timbre", "timbre"),
    ):
        if pk in p:
            vm[uk] = int(_clamp(int(p[pk]), -100, 100))
    if p.get("voice_modify_sound_effects"):
        vm["sound_effects"] = str(p["voice_modify_sound_effects"])
    if vm:
        body["voice_modify"] = vm
    if audio_setting:
        body["audio_setting"] = audio_setting
    return body


# voice_modify.sound_effects 档位（doc「声音效果」表；前端下拉与 CLI --sound-effect 共用此真源）
_SOUND_EFFECTS = (
    TtsSoundEffect(effect_id="spacious_echo", name="空旷回音"),
    TtsSoundEffect(effect_id="auditorium_echo", name="礼堂广播"),
    TtsSoundEffect(effect_id="lofi_telephone", name="电话失真"),
    TtsSoundEffect(effect_id="robotic", name="电音"),
)


def _mk_entry(
    logical_id: str,
    display_name: str,
    description: str,
    emotions: tuple[str, ...],
    interjections: tuple[str, ...] = (),
) -> ModelEntry:
    return ModelEntry(
        logical_id=logical_id,
        backend_model_id=logical_id,
        kind="text_to_speech",
        display_name=display_name,
        description=description,
        prompt_max_length=10000,
        default_params=dict(_DEFAULT_PARAMS),
        tts_config=TtsConfig(
            endpoint_style="t2a_v2",
            voices=MINIMAX_VOICES,
            languages=_MINIMAX_LANGUAGE_BOOST,
            language_param="language_boost",
            emotions=emotions,
            speed_range=(0.5, 2.0),
            vol_range=(0.1, 10.0),
            pitch_range=(-12, 12),
            formats=("mp3", "wav", "flac"),
            sample_rates=(8000, 16000, 22050, 24000, 32000, 44100),
            bitrates=(32000, 64000, 128000, 256000),
            supports_pause_markup=True,
            interjections=interjections,
            supports_pronunciation_dict=True,
            supports_voice_mix=True,
            supports_voice_modify=True,
            sound_effects=_SOUND_EFFECTS,
            tts_body_builder=_minimax_t2a_body,
        ),
    )


ENTRY_SPEECH_2_8_HD = _mk_entry(
    "speech-2.8-hd",
    "MiniMax Speech 2.8 HD",
    "MiniMax 最新一代高清语音合成，支持语气词标签与更细腻的情绪表达。",
    _EMOTIONS_2_8,
    _INTERJECTIONS_28,
)
ENTRY_SPEECH_2_8_TURBO = _mk_entry(
    "speech-2.8-turbo",
    "MiniMax Speech 2.8 Turbo",
    "MiniMax 2.8 系低延迟版，语气词标签与情绪表现同 HD。",
    _EMOTIONS_2_8,
    _INTERJECTIONS_28,
)
ENTRY_SPEECH_2_6_HD = _mk_entry(
    "speech-2.6-hd",
    "MiniMax Speech 2.6 HD",
    "MiniMax 2.6 高清语音合成，情绪支持含低语（whisper）。",
    _EMOTIONS_2_6,
)
ENTRY_SPEECH_2_6_TURBO = _mk_entry(
    "speech-2.6-turbo",
    "MiniMax Speech 2.6 Turbo",
    "MiniMax 2.6 系低延迟版，情绪支持含低语（whisper）。",
    _EMOTIONS_2_6,
)
ENTRY_SPEECH_02_HD = _mk_entry(
    "speech-02-hd",
    "MiniMax Speech 02 HD",
    "MiniMax 经典高清语音合成。",
    _BASE_EMOTIONS,
)
ENTRY_SPEECH_02_TURBO = _mk_entry(
    "speech-02-turbo",
    "MiniMax Speech 02 Turbo",
    "MiniMax 经典低延迟版语音合成。",
    _BASE_EMOTIONS,
)
