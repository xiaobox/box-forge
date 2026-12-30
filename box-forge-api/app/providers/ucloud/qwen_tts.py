"""通义千问 qwen3-tts-flash（/v1/audio/speech，JSON 响应含音频 URL）。
"""

from __future__ import annotations

from typing import Any

from app.providers.base import GenerationRequest
from app.providers.ucloud._common import ModelEntry, TtsConfig
from app.providers.ucloud.voices.qwen import QWEN_TTS_VOICES

_QWEN_LANGUAGES = (
    "Auto",
    "Chinese",
    "English",
    "German",
    "Italian",
    "Portuguese",
    "Spanish",
    "Japanese",
    "Korean",
    "French",
    "Russian",
)


def _qwen_tts_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "input": req.prompt,
        "voice": str(p.get("voice") or ""),
    }
    lang = str(p.get("language_type") or "")
    # 不传 = Auto（doc 明确）；只有用户显式选了具体语种才发 metadata
    if lang and lang.lower() != "auto":
        body["metadata"] = {"language_type": lang}
    return body


ENTRY_QWEN3_TTS_FLASH = ModelEntry(
    logical_id="qwen3-tts-flash",
    backend_model_id="qwen3-tts-flash",
    kind="text_to_speech",
    display_name="通义千问 TTS Flash",
    description="低延迟多语种合成，拟人音色含中文方言，同一音色可输出多语言内容。",
    prompt_max_length=600,
    tts_config=TtsConfig(
        endpoint_style="speech_json",
        voices=QWEN_TTS_VOICES,
        languages=_QWEN_LANGUAGES,
        language_param="language_type",
        tts_body_builder=_qwen_tts_body,
    ),
)
