import type { ModelInfo, TtsInfo } from "../../../lib/types";
import type { ParamRecord, TtsVoiceMode, VoiceParamsValue } from "../types";

/** model.tts + default_params → base params 的标量默认值（voice/speed/vol/pitch/
 *  format/sample_rate/bitrate）。TTS entry 的 supported_params 恒 {}（设计契约 §1，
 *  box-forge-api/app/providers/ucloud/_common.py TtsConfig 类注释），base 的
 *  deriveDefaultParams 对 TTS 永远算出 {}，必须用本函数单独初始化。 */
export function deriveTtsDefaultParams(
  tts: TtsInfo,
  defaultParams: Record<string, unknown>,
): ParamRecord {
  const out: ParamRecord = {};
  if (tts.voices.length > 0) {
    const dv = typeof defaultParams.voice === "string" ? defaultParams.voice : undefined;
    out.voice = dv && tts.voices.some((v) => v.voice_id === dv) ? dv : tts.voices[0].voice_id;
  }
  if (tts.speed_range) {
    const [lo, hi] = tts.speed_range;
    const dv = typeof defaultParams.speed === "number" ? defaultParams.speed : 1;
    out.speed = Math.min(hi, Math.max(lo, dv));
  }
  if (tts.vol_range) {
    const [lo, hi] = tts.vol_range;
    const dv = typeof defaultParams.vol === "number" ? defaultParams.vol : 1;
    out.vol = Math.min(hi, Math.max(lo, dv));
  }
  if (tts.pitch_range) {
    const [lo, hi] = tts.pitch_range;
    const dv = typeof defaultParams.pitch === "number" ? defaultParams.pitch : 0;
    out.pitch = Math.min(hi, Math.max(lo, dv));
  }
  if (tts.formats.length > 0) {
    const dv = typeof defaultParams.format === "string" ? defaultParams.format : undefined;
    out.format = dv && tts.formats.includes(dv) ? dv : tts.formats[0];
  }
  if (tts.sample_rates.length > 0) {
    const dv = typeof defaultParams.sample_rate === "number" ? defaultParams.sample_rate : undefined;
    out.sample_rate = dv && tts.sample_rates.includes(dv) ? dv : tts.sample_rates[0];
  }
  if (tts.bitrates.length > 0) {
    const dv = typeof defaultParams.bitrate === "number" ? defaultParams.bitrate : undefined;
    out.bitrate = dv && tts.bitrates.includes(dv) ? dv : tts.bitrates[0];
  }
  return out;
}

/** 切回内置音色时的参数修正（设计契约 §3：情感参考音频仅克隆模式可用）：
 *  emo_control_method 1 → 0；当前音色不在模型音色表里时换成默认音色。无改动返回原引用。 */
export function presetVoiceModeParams(model: ModelInfo | undefined, params: ParamRecord): ParamRecord {
  const tts = model?.tts;
  const hasValidVoice =
    typeof params.voice === "string" && tts?.voices.some((v) => v.voice_id === params.voice);
  const defaults = !hasValidVoice && tts ? deriveTtsDefaultParams(tts, model?.default_params ?? {}) : {};
  let next = params;
  if (params.emo_control_method === 1) {
    next = { ...next, emo_control_method: 0 };
  }
  if (typeof defaults.voice === "string") {
    next = { ...next, voice: defaults.voice };
  }
  return next;
}

/** 「内置音色 / 克隆我的声音」切换：克隆只改模式（保留已选内置音色）；切回内置清两段参考音频。
 *  model 可缺省（模型列表未就绪），此时只做不依赖音色表的修正，与 presetVoiceModeParams 一致。 */
export function applyVoiceMode(
  model: ModelInfo | undefined,
  value: VoiceParamsValue,
  mode: TtsVoiceMode,
): VoiceParamsValue {
  if (mode === "clone") return { ...value, voiceMode: mode };
  return {
    ...value,
    voiceMode: mode,
    speakerAssetId: null,
    emoAssetId: null,
    params: presetVoiceModeParams(model, value.params),
  };
}

export const TEXT_EMO_WEIGHT_DEFAULT = 0.6;

/** 情绪控制方式切换：选「文字描述」且没设过权重时补默认权重；非「参考音频」清掉情感参考音频。 */
export function applyEmoControlMethod(value: VoiceParamsValue, method: number): VoiceParamsValue {
  let params: ParamRecord = { ...value.params, emo_control_method: method };
  if (method === 3 && value.params.emo_weight === undefined) {
    params = { ...params, emo_weight: TEXT_EMO_WEIGHT_DEFAULT };
  }
  return { ...value, params, emoAssetId: method !== 1 ? null : value.emoAssetId };
}

/** 画布「声音要求」（IndexTTS 文字描述）：有字 = 文字描述模式，清空 = 不控制情绪。描述只控制语气，不会被念出来。 */
export function applyEmoTextRequirement(value: VoiceParamsValue, text: string): VoiceParamsValue {
  const next = applyEmoControlMethod(value, text.trim() ? 3 : 0);
  return { ...next, params: { ...next.params, emo_text: text } };
}

/** 语音页「高级设置」段是否出现。 */
export function ttsHasAdvancedControls(tts: TtsInfo): boolean {
  return (
    tts.formats.length > 0 ||
    tts.sample_rates.length > 0 ||
    tts.bitrates.length > 0 ||
    tts.supports_pronunciation_dict ||
    tts.supports_voice_mix ||
    tts.supports_voice_modify ||
    tts.supports_voice_clone
  );
}

/** 语速滑杆步长：下限是 0.1 的整数倍用 0.1，否则 0.05（IndexTTS 下限 0.25，默认 1 要落在刻度上）。 */
export function speedStep(range: readonly number[]): number {
  const tenths = (range[0] ?? 0) * 10;
  return Math.abs(tenths - Math.round(tenths)) < 1e-9 ? 0.1 : 0.05;
}
