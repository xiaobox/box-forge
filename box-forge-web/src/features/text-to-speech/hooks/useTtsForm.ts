import { useRef, useState } from "react";
import type { Generation, ModelInfo, ReuseAdjustment, TtsInfo } from "../../../lib/types";
import { useGenerationFormBase } from "../../../shared/hooks/useGenerationFormBase";
import { buildVoiceRequest } from "../../../shared/generation-requests";
import { reconcileTtsParams } from "../lib/reconcileTtsParams";
import {
  applyVoiceMode,
  deriveTtsDefaultParams,
} from "../../../shared/generation-params/lib/ttsVoice";
import type { TimberWeight, TtsVoiceMode, VoiceParamsValue } from "../../../shared/generation-params/types";

export type { TimberWeight, TtsVoiceMode } from "../../../shared/generation-params/types";

const TTS_MODEL_FILTER = (m: ModelInfo) => m.kind === "text_to_speech";

interface Params {
  onCreated: (g: Generation) => void;
  isGenerating: boolean;
  /** 示例文案点选回填（同 t2i exampleSeed 范式）；变化时覆盖当前 prompt。 */
  initialPrompt?: string;
  /** 复用历史 generation 时传入；hook 内部 fetch + reconcile + 一次性应用到表单 state。 */
  reuseFromGenerationId?: string;
  /** 每次用户显式触发「再次生成」时递增；同 id 重复点击也要重新回填。 */
  reuseRequestKey?: number;
  /** 作品归属项目；省略/无效时后端兜底落默认项目。 */
  selectedProjectId?: string | null;
}

/** reconcileTtsParams 返回的统一 params 袋（标量 + emo_vec/timber_weights/
 *  pronunciation_tones/voice_mode）拆成 base scalar params 与本 hook 的扩展 state。 */
function splitReconciledParams(params: Record<string, unknown>): {
  scalarParams: Record<string, string | number | boolean>;
  voiceMode: TtsVoiceMode;
  emoVec: number[];
  timberWeights: TimberWeight[];
  pronunciationTones: string[];
} {
  const scalarParams: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (k === "voice_mode" || k === "emo_vec" || k === "timber_weights" || k === "pronunciation_tones") {
      continue;
    }
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      scalarParams[k] = v;
    }
  }
  return {
    scalarParams,
    voiceMode: params.voice_mode === "clone" ? "clone" : "preset",
    emoVec: Array.isArray(params.emo_vec) ? (params.emo_vec as number[]) : [],
    timberWeights: Array.isArray(params.timber_weights)
      ? (params.timber_weights as TimberWeight[])
      : [],
    pronunciationTones: Array.isArray(params.pronunciation_tones)
      ? (params.pronunciation_tones as string[])
      : [],
  };
}

interface TtsReusePending {
  snapParams: Record<string, unknown>;
  inputAssetIds: (string | null)[];
}

/**
 * TTS PromptForm 的状态 hook。100% 走 useGenerationFormBase（modelFilter =
 * kind === "text_to_speech"）；TTS 独有的是一批不能塞进 base scalar params 的
 * 复杂值（emo_vec / timber_weights / pronunciation_tones 数组、speaker/emo 参考
 * 音频 asset id），以及 voice_mode 驱动的重置语义。
 *
 * base 的通用 reconcileReuse 对 TTS 没用——TTS entry 的 supported_params 恒 {}，
 * 泛型循环只能算出空 params。TTS 专属的 reuse 对齐走 reconcileTtsParams（纯函数，
 * lib/reconcileTtsParams.ts），本 hook 只负责编排：sameModel 时立即 apply；换模型
 * 时存 pending 交给 onSelectedModelReset(model) 用新 model.tts 消费（同
 * useT2VForm 的 t2vReusePendingRef 范式）。
 *
 * 详见 接口约定。
 */
export function useTtsForm({
  onCreated,
  isGenerating,
  initialPrompt = "",
  reuseFromGenerationId,
  reuseRequestKey,
  selectedProjectId,
}: Params) {
  const [voiceMode, setVoiceModeRaw] = useState<TtsVoiceMode>("preset");
  const [emoVec, setEmoVec] = useState<number[]>([]);
  const [timberWeights, setTimberWeights] = useState<TimberWeight[]>([]);
  const [pronunciationTones, setPronunciationTones] = useState<string[]>([]);
  const [speakerAssetId, setSpeakerAssetId] = useState<string | null>(null);
  const [emoAssetId, setEmoAssetId] = useState<string | null>(null);
  const [ttsAdjustments, setTtsAdjustments] = useState<ReuseAdjustment[]>([]);

  const ttsReusePendingRef = useRef<TtsReusePending | null>(null);

  function resetTtsExtensionState(model: ModelInfo) {
    setVoiceModeRaw("preset");
    setEmoVec([]);
    setTimberWeights([]);
    setPronunciationTones([]);
    setSpeakerAssetId(null);
    setEmoAssetId(null);
    if (model.tts) {
      base.setParams(deriveTtsDefaultParams(model.tts, model.default_params ?? {}));
    }
  }

  /** 用 reconcileTtsParams 对齐一份历史 params 到目标 model，把结果拆开塞进 base
   *  scalar params + 本 hook 的扩展 state；参考音频存活性走 base 已探测好的
   *  `liveInputAssetIds`（顺序同 Generation.input_asset_ids = [speaker, emo?]）。 */
  function applyTtsReuseState(
    snapParams: Record<string, unknown>,
    model: ModelInfo,
    liveInputAssetIds: (string | null)[],
  ): ReuseAdjustment[] {
    const tts = model.tts;
    if (!tts) return [];
    const reconciled = reconcileTtsParams(snapParams, tts);
    const parsed = splitReconciledParams(reconciled.params);
    const adjustments = [...reconciled.adjustments];
    // reuse 第三档兜底：克隆模式的 speaker 参考音频已被删除 → 不能停在
    // 「clone + 无音频 + 无 voice」的不可提交态；降级回内置音色（voice 取目标
    // model 默认音色），情感参考音频（method=1，克隆专属，设计契约 §3）一并归零。
    if (parsed.voiceMode === "clone" && !liveInputAssetIds[0]) {
      parsed.voiceMode = "preset";
      const defaults = deriveTtsDefaultParams(tts, model.default_params ?? {});
      if (typeof defaults.voice === "string") {
        parsed.scalarParams.voice = defaults.voice;
      }
      if (parsed.scalarParams.emo_control_method === 1) {
        parsed.scalarParams.emo_control_method = 0;
      }
      adjustments.push({ kind: "tts_clone_audio_lost" });
    }
    base.setParams(parsed.scalarParams);
    setVoiceModeRaw(parsed.voiceMode);
    setEmoVec(parsed.emoVec);
    setTimberWeights(parsed.timberWeights);
    setPronunciationTones(parsed.pronunciationTones);
    if (parsed.voiceMode === "clone") {
      setSpeakerAssetId(liveInputAssetIds[0] ?? null);
      setEmoAssetId(
        parsed.scalarParams.emo_control_method === 1 ? liveInputAssetIds[1] ?? null : null,
      );
    } else {
      setSpeakerAssetId(null);
      setEmoAssetId(null);
    }
    return adjustments;
  }

  const base = useGenerationFormBase({
    onCreated,
    initialPrompt,
    isGenerating,
    reuseFromGenerationId,
    reuseRequestKey,
    modelFilter: TTS_MODEL_FILTER,
    onSelectedModelReset: (model) => {
      const pending = ttsReusePendingRef.current;
      ttsReusePendingRef.current = null;
      if (pending && model.tts) {
        setTtsAdjustments(applyTtsReuseState(pending.snapParams, model, pending.inputAssetIds));
        return;
      }
      resetTtsExtensionState(model);
    },
    onApplyReuse: (snap, _live, sameModel, result) => {
      if (sameModel) {
        // sameModel：selectedModel 尚未（也不会）变，base.selectedModel 此刻已经
        // 是目标 model 本身（闭包在 effect 触发时读取，届时 base 已完成赋值，见
        // useT2VForm 同款范式）。
        const model = base.selectedModel;
        if (!model?.tts) return;
        setTtsAdjustments(applyTtsReuseState(snap.params, model, result.inputAssetIds));
      } else {
        // 换模型：selectedModel 还是旧模型，拿不到目标 model.tts；存 pending，
        // 交给上面 onSelectedModelReset(model) 用新 model 重新 reconcile。
        ttsReusePendingRef.current = { snapParams: snap.params, inputAssetIds: result.inputAssetIds };
      }
    },
    buildSubmitPayload: ({ prompt, params, selectedModel }) =>
      buildVoiceRequest({
        model: selectedModel,
        prompt,
        value: { params, voiceMode, emoVec, timberWeights, pronunciationTones, speakerAssetId, emoAssetId },
        selectedProjectId,
      }),
  });

  const selectedTts: TtsInfo | null = base.selectedModel?.tts ?? null;

  const voiceParamsValue: VoiceParamsValue = {
    params: base.params,
    voiceMode,
    emoVec,
    timberWeights,
    pronunciationTones,
    speakerAssetId,
    emoAssetId,
  };
  // 组件已按 applyVoiceMode / applyEmoControlMethod 算好完整的下一个值，这里只派发变了的字段：
  // 旧渲染闭包里的调用只会写它真正改动的那一项，不会把之后的修改冲掉。
  function setVoiceParamsValue(next: VoiceParamsValue) {
    if (next.params !== base.params) base.setParams(next.params);
    if (next.voiceMode !== voiceMode) setVoiceModeRaw(next.voiceMode);
    if (next.emoVec !== emoVec) setEmoVec(next.emoVec);
    if (next.timberWeights !== timberWeights) setTimberWeights(next.timberWeights);
    if (next.pronunciationTones !== pronunciationTones) setPronunciationTones(next.pronunciationTones);
    if (next.speakerAssetId !== speakerAssetId) setSpeakerAssetId(next.speakerAssetId);
    if (next.emoAssetId !== emoAssetId) setEmoAssetId(next.emoAssetId);
  }

  /** voice_mode 切换的用户语义（非 reuse 回填路径）：clone 提交时不带 voice，
   *  但表单切换本身保留用户已选内置音色；切回 preset 清 speaker/emo 参考音频
   *  并把 emo_control_method 从 1 重置 0（设计契约 §3：情感参考音频仅克隆模式可用）。 */
  function setVoiceMode(mode: TtsVoiceMode) {
    setVoiceParamsValue(applyVoiceMode(base.selectedModel, voiceParamsValue, mode));
  }

  return {
    ...base,
    reuseAdjustments: [...base.reuseAdjustments, ...ttsAdjustments],
    dismissAdjustments: () => {
      base.dismissAdjustments();
      setTtsAdjustments([]);
    },
    selectedTts,
    voiceMode,
    setVoiceMode,
    emoVec,
    setEmoVec,
    timberWeights,
    setTimberWeights,
    pronunciationTones,
    setPronunciationTones,
    speakerAssetId,
    setSpeakerAssetId,
    emoAssetId,
    setEmoAssetId,
    voiceParamsValue,
    setVoiceParamsValue,
  };
}
