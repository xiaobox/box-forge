import type { ModelInfo } from "../../lib/types";
import type { ParamRecord } from "../hooks/generationFormState";
import { applyEmoTextRequirement, deriveTtsDefaultParams } from "../generation-params/lib/ttsVoice";
import type { VoiceParamsValue } from "../generation-params/types";

/** 画布语音节点存的东西：音色（= 语音参数 voice）、声音要求（MiniMax 情绪值 / IndexTTS 文字描述）、语速与语言。 */
export interface CanvasVoiceInput {
  voice: string | null;
  style: string | null;
  params: Record<string, unknown>;
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

/**
 * 画布语音节点 → 语音参数表单值（spec §6.3「语音生成」；画布不做克隆，恒为内置音色）：
 * 模型默认值打底；节点参数里只取语速与这个模型的语言键（其余键不理）；再放音色；
 * 声音要求：模型有情绪选项时非空才写 emotion；否则只要支持情绪控制就一律按文字描述处理——
 * 为空时得到 emo_control_method=0、emo_text=""（不控制情绪）。
 * 与后端 app/canvas/params.py::voice_request_params 一一对应，前后端对照用例表 voice 段守护。
 */
export function canvasVoiceValue(model: ModelInfo, input: CanvasVoiceInput): VoiceParamsValue {
  const tts = model.tts;
  const base: ParamRecord = tts ? deriveTtsDefaultParams(tts, model.default_params ?? {}) : {};
  // 语速只在模型有语速范围时生效、语言键只认本模型且声明了语言时生效（与后端同口径，换模型留下的键不提交）
  if (tts?.speed_range && tts.speed_range.length > 0 && "speed" in input.params && isScalar(input.params.speed)) {
    base.speed = input.params.speed;
  }
  const languageKey = tts?.language_param ?? "";
  if (languageKey && tts && tts.languages.length > 0 && languageKey in input.params && isScalar(input.params[languageKey])) {
    base[languageKey] = input.params[languageKey];
  }
  if (input.voice) base.voice = input.voice;
  let value: VoiceParamsValue = {
    params: base,
    voiceMode: "preset",
    emoVec: [],
    timberWeights: [],
    pronunciationTones: [],
    speakerAssetId: null,
    emoAssetId: null,
  };
  const style = input.style ?? "";
  if (tts && tts.emotions.length > 0) {
    if (style) value = { ...value, params: { ...value.params, emotion: style } };
  } else if (tts?.supports_emotion_control) {
    value = applyEmoTextRequirement(value, style);
  }
  return value;
}
