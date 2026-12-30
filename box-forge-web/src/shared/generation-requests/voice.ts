import type { ModelInfo } from "../../lib/types";
import type { VoiceParamsValue } from "../generation-params/types";
import type { SubmitPayloadOrError } from "../hooks/useGenerationFormBase";

const EMO_VEC_DIMENSIONS = 8;
const EMO_VEC_DIM_MAX = 1.2;
const EMO_VEC_SUM_MAX = 1.5;
const TIMBER_WEIGHTS_MAX = 4;
const TIMBER_WEIGHT_MIN = 1;
const TIMBER_WEIGHT_MAX = 100;

export interface VoiceRequestInput {
  model: ModelInfo;
  prompt: string;
  value: VoiceParamsValue;
  selectedProjectId?: string | null;
}

/**
 * 语音生成请求组装（自 useTtsForm.buildSubmitPayload 原样挪来；画布子集由后端 build_voice_request
 * 按同一语义组装，前后端对照用例表 voice 段守护）。
 */
export function buildVoiceRequest({ model, prompt, value, selectedProjectId }: VoiceRequestInput): SubmitPayloadOrError {
  const { params, voiceMode, speakerAssetId, emoAssetId, timberWeights, emoVec, pronunciationTones } = value;
  const tts = model.tts;
  if (!tts) return "该模型不支持语音生成";

  const submitParams: Record<string, unknown> = { ...params, voice_mode: voiceMode, n: 1 };
  const inputAssetIds: string[] = [];

  if (voiceMode === "clone") {
    if (!tts.supports_voice_clone) return "当前模型不支持克隆音色";
    if (!speakerAssetId) return "请上传参考音频";
    delete submitParams.voice;
    inputAssetIds.push(speakerAssetId);
    if (submitParams.emo_control_method === 1) {
      if (!emoAssetId) return "请上传情感参考音频，或改用其他情感控制方式";
      inputAssetIds.push(emoAssetId);
    }
  } else {
    // 不可达防御：preset 态下 emo_control_method=1 的两个显式入口都已拦截
    // （setVoiceMode 切回 preset 时归零 / reconcile+reuse 降级时归零），这里
    // 是 CLI 式直改 params 的 last-mile 兜底，防「情感参考音频」泄漏进 preset 提交。
    if (submitParams.emo_control_method === 1) delete submitParams.emo_control_method;
    if (timberWeights.length > 0) {
      if (!tts.supports_voice_mix) return "当前模型不支持音色混合";
      if (timberWeights.length > TIMBER_WEIGHTS_MAX) {
        return `音色混合最多支持 ${TIMBER_WEIGHTS_MAX} 个音色`;
      }
      const validVoiceIds = new Set(tts.voices.map((v) => v.voice_id));
      for (const w of timberWeights) {
        if (!validVoiceIds.has(w.voice_id)) return "音色混合包含未知音色";
        if (!(w.weight >= TIMBER_WEIGHT_MIN && w.weight <= TIMBER_WEIGHT_MAX)) {
          return `音色混合权重需在 ${TIMBER_WEIGHT_MIN}-${TIMBER_WEIGHT_MAX} 之间`;
        }
      }
      submitParams.timber_weights = timberWeights;
      delete submitParams.voice;
    } else {
      const voice = String(submitParams.voice ?? "").trim();
      if (!voice) return "请选择音色";
      if (!tts.voices.some((v) => v.voice_id === voice)) return "请选择音色";
    }
  }

  if (emoVec.length > 0) {
    if (!tts.supports_emotion_control) return "当前模型不支持情绪向量控制";
    if (emoVec.length !== EMO_VEC_DIMENSIONS) return `情绪向量需要 ${EMO_VEC_DIMENSIONS} 个数值`;
    if (emoVec.some((v) => v < 0 || v > EMO_VEC_DIM_MAX)) {
      return `情绪向量单项数值需在 0-${EMO_VEC_DIM_MAX} 之间`;
    }
    if (emoVec.reduce((a, b) => a + b, 0) > EMO_VEC_SUM_MAX) {
      return `情绪向量数值总和不能超过 ${EMO_VEC_SUM_MAX}`;
    }
    submitParams.emo_vec = emoVec;
  }

  if (pronunciationTones.length > 0) {
    if (!tts.supports_pronunciation_dict) return "当前模型不支持发音字典";
    submitParams.pronunciation_tones = pronunciationTones;
  }

  return {
    kind: "text_to_speech",
    model_id: model.model_id,
    prompt: prompt.trim(),
    params: submitParams,
    input_asset_ids: inputAssetIds,
    project_id: selectedProjectId ?? null,
  };
}
