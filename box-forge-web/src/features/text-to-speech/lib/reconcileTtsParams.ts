import type { ReuseAdjustment, TtsInfo } from "../../../lib/types";

/** IndexTTS `emo_vec`：8 维、每维 [0,1.2]、总和 ≤1.5（设计契约 §2 / 后端
 *  `_validate_emo_vec`，box-forge-api/app/services/generation_service.py）。
 *  越界不是逐维 clamp——整体丢弃，与后端「越界直接拒绝」的语义一致。 */
const EMO_VEC_DIMENSIONS = 8;
const EMO_VEC_DIM_MAX = 1.2;
const EMO_VEC_SUM_MAX = 1.5;

/** MiniMax `timber_weights` 音色混合：≤4 条，weight∈[1,100]（同上后端
 *  `_validate_timber_weights`）。 */
const TIMBER_WEIGHTS_MAX = 4;
const TIMBER_WEIGHT_MIN = 1;
const TIMBER_WEIGHT_MAX = 100;

export interface ReconcileTtsResult {
  /** Generation.params 扁平键契约的原样结构（标量 + emo_vec/timber_weights/
   *  pronunciation_tones 数组）。useTtsForm.onApplyReuse 据此拆分回填 base params
   *  与自己的扩展 state（emoVec/timberWeights/pronunciationTones/voiceMode）。 */
  params: Record<string, unknown>;
  adjustments: ReuseAdjustment[];
}

function clampRangeParam(
  params: Record<string, unknown>,
  key: string,
  range: readonly [number, number] | number[] | null,
  adjustments: ReuseAdjustment[],
): void {
  if (!(key in params)) return;
  if (!range || range.length !== 2) {
    delete params[key];
    return;
  }
  const raw = params[key];
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(num)) {
    delete params[key];
    return;
  }
  const [lo, hi] = range;
  const clamped = Math.min(hi, Math.max(lo, num));
  if (clamped !== num) {
    adjustments.push({ kind: "param", key, original: num, fallback: clamped });
  }
  params[key] = clamped;
}

function clampEnumParam(
  params: Record<string, unknown>,
  key: string,
  options: readonly (string | number)[],
  adjustments: ReuseAdjustment[],
): void {
  if (!(key in params)) return;
  if (options.length === 0) {
    delete params[key];
    return;
  }
  const raw = params[key];
  const match = options.find((o) => String(o) === String(raw));
  if (match === undefined) {
    const original =
      typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean"
        ? raw
        : String(raw);
    adjustments.push({ kind: "param", key, original, fallback: options[0] });
    params[key] = options[0];
  }
}

function isValidEmoVec(vec: unknown): vec is number[] {
  return (
    Array.isArray(vec) &&
    vec.length === EMO_VEC_DIMENSIONS &&
    vec.every((v) => typeof v === "number" && v >= 0 && v <= EMO_VEC_DIM_MAX) &&
    (vec as number[]).reduce((a, b) => a + b, 0) <= EMO_VEC_SUM_MAX
  );
}

function isValidTimberWeights(raw: unknown, validVoiceIds: Set<string>): boolean {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > TIMBER_WEIGHTS_MAX) return false;
  return raw.every((m) => {
    if (!m || typeof m !== "object") return false;
    const entry = m as { voice_id?: unknown; weight?: unknown };
    if (typeof entry.voice_id !== "string" || !validVoiceIds.has(entry.voice_id)) return false;
    return (
      typeof entry.weight === "number" &&
      entry.weight >= TIMBER_WEIGHT_MIN &&
      entry.weight <= TIMBER_WEIGHT_MAX
    );
  });
}

/**
 * 把一条历史 generation 的 TTS params（Generation.params，任意 JSON）对齐到目标
 * model 的 TtsInfo 能力矩阵：voice 下线清空、数值越域 clamp、emo_vec/timber_weights
 * 越界或目标不支持时整体丢弃、克隆模式在目标不支持克隆时降级 preset。
 *
 * 纯函数，不做资产存活性判断——input_asset_ids（speaker/emo 参考音频）的存活
 * 检查复用 useGenerationFormBase 内建的通用 reconcileReuse（同一套 liveAssetIds
 * 探测机制），useTtsForm.onApplyReuse 把两边结果拼在一起。
 */
export function reconcileTtsParams(
  snapParams: Record<string, unknown>,
  tts: TtsInfo,
): ReconcileTtsResult {
  const adjustments: ReuseAdjustment[] = [];
  const params: Record<string, unknown> = { ...snapParams };

  // voice_mode：克隆模式在目标不支持时降级为 preset；情感参考音频（method=1）
  // 是克隆模式的专属能力（设计契约 §3），一并归零。
  let voiceMode: "preset" | "clone" = params.voice_mode === "clone" ? "clone" : "preset";
  if (voiceMode === "clone" && !tts.supports_voice_clone) {
    adjustments.push({ kind: "param", key: "voice_mode", original: "clone", fallback: "preset" });
    voiceMode = "preset";
    params.emo_control_method = 0;
  }
  params.voice_mode = voiceMode;

  if (voiceMode === "clone") {
    // 克隆模式的声音来自参考音频，不是枚举 voice_id。
    delete params.voice;
  } else {
    const validVoiceIds = new Set(tts.voices.map((v) => v.voice_id));
    const rawVoice = typeof params.voice === "string" ? params.voice : "";
    if (rawVoice && !validVoiceIds.has(rawVoice)) {
      adjustments.push({ kind: "param", key: "voice", original: rawVoice, fallback: "" });
      params.voice = "";
    }
  }

  // preset 模式下情感参考音频方式（method=1）没有意义（结构上带不了音频文件）。
  if (voiceMode === "preset" && params.emo_control_method === 1) {
    params.emo_control_method = 0;
  }
  if ("emo_control_method" in params) {
    if (!tts.supports_emotion_control) {
      params.emo_control_method = 0;
    } else {
      const raw = params.emo_control_method;
      const num = typeof raw === "number" ? raw : Number(raw);
      params.emo_control_method = [0, 1, 2, 3].includes(num) ? num : 0;
    }
  }

  clampRangeParam(params, "speed", tts.speed_range, adjustments);
  clampRangeParam(params, "vol", tts.vol_range, adjustments);
  clampRangeParam(params, "pitch", tts.pitch_range, adjustments);
  clampEnumParam(params, "format", tts.formats, adjustments);
  clampEnumParam(params, "sample_rate", tts.sample_rates, adjustments);
  clampEnumParam(params, "bitrate", tts.bitrates, adjustments);

  if (typeof params.emotion === "string" && params.emotion && !tts.emotions.includes(params.emotion)) {
    adjustments.push({ kind: "param", key: "emotion", original: params.emotion, fallback: "" });
    params.emotion = "";
  }

  if ("emo_vec" in params) {
    if (!isValidEmoVec(params.emo_vec)) {
      adjustments.push({ kind: "param", key: "emo_vec", original: "越界", fallback: "已清除" });
      delete params.emo_vec;
    }
  }

  if ("timber_weights" in params) {
    const validVoiceIds = new Set(tts.voices.map((v) => v.voice_id));
    if (!tts.supports_voice_mix || !isValidTimberWeights(params.timber_weights, validVoiceIds)) {
      if (tts.supports_voice_mix) {
        // 目标支持混音但内容不合法（未知音色 / 权重越界等）→ 提示已清除；
        // 目标压根不支持混音时静默丢弃（跟 voice/param 下线同口径，不额外报噪音）。
        adjustments.push({
          kind: "param",
          key: "timber_weights",
          original: "无效",
          fallback: "已清除",
        });
      }
      delete params.timber_weights;
    }
  }

  if ("pronunciation_tones" in params && !tts.supports_pronunciation_dict) {
    delete params.pronunciation_tones;
  }

  return { params, adjustments };
}
