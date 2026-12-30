"""数字人 TTS 参数的单一校验来源（preview 路由 + create_generation 共用）。"""

from __future__ import annotations

from dataclasses import dataclass

TTS_TEXT_MAX = 1000
TTS_VOICE_LANGUAGES = frozenset({"zh", "en"})
TTS_MIN_VOICE_SPEED = 0.8
TTS_MAX_VOICE_SPEED = 2.0


@dataclass(frozen=True)
class NormalizedTtsParams:
    text: str
    voice_id: str
    voice_language: str
    voice_speed: float


def _coerce_speed(raw: object) -> float | None:
    if not isinstance(raw, int | float | str):
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def validate_tts_params(
    text: str | None,
    voice_id: str | None,
    voice_language: str | None,
    voice_speed: object,
) -> NormalizedTtsParams:
    t = (text or "").strip()
    vid = (voice_id or "").strip()
    lang = voice_language or "zh"
    speed = _coerce_speed(voice_speed)
    if not t or len(t) > TTS_TEXT_MAX:
        raise ValueError(f"digital_human tts mode requires tts_text (1..{TTS_TEXT_MAX} chars)")
    if not vid:
        raise ValueError("digital_human tts mode requires voice_id")
    if lang not in TTS_VOICE_LANGUAGES:
        raise ValueError("digital_human tts mode requires voice_language = zh | en")
    if speed is None or not (TTS_MIN_VOICE_SPEED <= speed <= TTS_MAX_VOICE_SPEED):
        raise ValueError("digital_human tts mode requires voice_speed 0.8..2.0")
    return NormalizedTtsParams(
        text=t, voice_id=vid, voice_language=lang, voice_speed=round(speed, 1)
    )
