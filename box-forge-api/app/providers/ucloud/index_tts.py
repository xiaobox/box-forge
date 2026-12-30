"""IndexTTS-2（内置音色 `/v1/audio/speech` + 声音克隆 `/v1/audio/infer`）。

音频类型需通过文件内容识别。克隆接口使用 emo_alpha，预设音色使用 emo_weight。
"""

from __future__ import annotations

from typing import Any

from app.providers.base import GenerationRequest
from app.providers.ucloud._common import ModelEntry, TtsConfig
from app.providers.ucloud.voices.index_tts import INDEX_TTS_VOICES


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


_EMO_VEC_DIM_MAX = 1.2
_EMO_VEC_SUM_MAX = 1.5


def _clamp_emo_vec(raw: Any) -> list[float]:
    """逐维 clamp 到 [0, 1.2]；总和 >1.5 时等比缩放到 1.5（保留相对比例）。

    create 校验（generation_service._validate_emo_vec）已经前置拦截同样越界的
    输入，但这里仍是 CLI/API 直连绕过路由校验后的最后防线（docstring 同族的
    500 model_server_error 风险，spec §5.1 #4e），必须自成一档、不依赖上游调用者
    已校验过。
    """
    values = [_clamp(float(x), 0.0, _EMO_VEC_DIM_MAX) for x in raw]
    total = sum(values)
    if total > _EMO_VEC_SUM_MAX:
        scale = _EMO_VEC_SUM_MAX / total
        values = [v * scale for v in values]
    return values


def _safe_emo_control_method(raw: Any) -> int:
    """接受 int / float / "1" / "1.0" 等形式，安全归一为 0-3；解析失败或越界归 0。"""
    try:
        method = int(float(raw))
    except (TypeError, ValueError):
        return 0
    return method if method in (0, 1, 2, 3) else 0


def _clamp_nonnegative_int(raw: Any) -> int:
    try:
        value = int(float(raw))
    except (TypeError, ValueError):
        return 0
    return max(0, value)


def _index_tts_common_fields(p: dict[str, Any]) -> dict[str, Any]:
    """两个端点共用的字段（speed/采样率/情绪控制方法及关联字段等，emo_weight 除外
    ——那个字段两个端点名字不同，由各自调用方单独处理）。

    限制越界参数，避免上游返回服务器错误。
    """
    fields: dict[str, Any] = {}
    if "speed" in p:
        fields["speed"] = _clamp(float(p["speed"]), 0.25, 4.0)
    if "sample_rate" in p:
        fields["sample_rate"] = int(p["sample_rate"])
    if "gain" in p:
        # doc 值域 (0,10]，0 为静音——静音输出对 TTS 无意义，下限 clamp 到 0.1
        # 而不是 0，保证越界输入仍产出可听音频
        fields["gain"] = _clamp(float(p["gain"]), 0.1, 10.0)
    if "interval_silence" in p:
        fields["interval_silence"] = _clamp_nonnegative_int(p["interval_silence"])
    if "max_text_tokens_per_sentence" in p:
        fields["max_text_tokens_per_sentence"] = _clamp_nonnegative_int(
            p["max_text_tokens_per_sentence"]
        )
    if "emo_control_method" in p:
        # 合法值 0-3（0 无 / 1 参考音频 / 2 向量 / 3 文本）；越界或非法类型归 0（关闭情感控制）
        fields["emo_control_method"] = _safe_emo_control_method(p["emo_control_method"])
    if "emo_vec" in p:
        fields["emo_vec"] = _clamp_emo_vec(p["emo_vec"])
    if "emo_text" in p:
        fields["emo_text"] = str(p["emo_text"])
    return fields


def _index_tts_speech_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """内置音色路径（`/v1/audio/speech`）。voice 必发；emo_weight 字段名不变。"""
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "input": req.prompt,
    }
    if p.get("voice"):
        body["voice"] = str(p["voice"])
    body.update(_index_tts_common_fields(p))
    if "emo_weight" in p:
        body["emo_weight"] = _clamp(float(p["emo_weight"]), 0.0, 1.0)
    if "emo_random" in p:
        body["emo_random"] = bool(p["emo_random"])
    return body


def _index_tts_infer_payload(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """声音克隆路径（`/v1/audio/infer` multipart 的 `payload` JSON 字符串部分）。

    无 model / voice——声音来自随请求上传的 speaker/emo 音频文件，不是枚举值。
    """
    p = req.params
    payload: dict[str, Any] = {"input": req.prompt}
    payload.update(_index_tts_common_fields(p))
    if "emo_weight" in p:
        # 实证 spec §5.1 #2b：infer 端点字段名是 emo_alpha，不是 emo_weight
        # （emo_weight 传给这个端点会被上游静默丢弃，用户调节情绪权重毫无效果）
        payload["emo_alpha"] = _clamp(float(p["emo_weight"]), 0.0, 1.0)
    if "emo_random" in p:
        # speech 端点叫 emo_random，infer 端点叫 use_random（doc 命名不一致）
        payload["use_random"] = bool(p["emo_random"])
    return payload


ENTRY_INDEX_TTS_2 = ModelEntry(
    logical_id="IndexTeam/IndexTTS-2",
    backend_model_id="IndexTeam/IndexTTS-2",
    kind="text_to_speech",
    display_name="IndexTTS 2",
    description="内置精选音色朗读，或用一段参考音频克隆声音，支持情绪向量/文本/参考音频三种情感控制方式。",
    prompt_max_length=600,
    tts_config=TtsConfig(
        endpoint_style="speech_binary",
        voices=INDEX_TTS_VOICES,
        supports_voice_clone=True,
        supports_emotion_control=True,
        speed_range=(0.25, 4.0),
        sample_rates=(22050, 24000, 44100, 48000),
        tts_body_builder=_index_tts_speech_body,
        infer_payload_builder=_index_tts_infer_payload,
    ),
)
