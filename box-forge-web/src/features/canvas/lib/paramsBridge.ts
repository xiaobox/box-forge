import type { ModelInfo, MultiPromptRow } from "../../../lib/types";
import type { ParamRecord } from "../../../shared/hooks/generationFormState";
import { fillParams } from "../../../shared/generation-params/lib/fillParams";
import type { ImageParamsValue, VideoParamsValue, VoiceParamsValue } from "../../../shared/generation-params/types";
import { canvasVoiceValue } from "../../../shared/generation-requests/canvasVoice";
import type { CanvasOp, GenVoiceData } from "../types";
import { jsonEqual } from "./canvasOps";

/**
 * 节点 data.params（表单值，第一部分 C1）↔ 共享参数组件的 value。显示时按 fillParams 补默认；写回只写组件交出的键。
 * 画布专属：图片张数固定 1（spec §6.3），可灵参考类型固定 feature（D7），语音恒为内置音色。
 * 张数与参考类型画布不显示，写回时一律改成固定值（与服务端 params.py image_form_values / video_form_values 同口径），
 * 节点里残留的旧值不会在界面看不到的地方挡住运行。
 */

/** 画布里视频参数组件只按真假判断有没有绑定视频（VideoParamsValue.videoAssetId 的注释）。 */
export const VIDEO_BOUND = "bound";
/** 没写过分镜时的那一条默认分镜：固定 id，重算不变（换系列时不会被当成改动写进去）。 */
const DEFAULT_SHOT_ID = "shot-1";

/**
 * fillParams 会把节点里的脏值（不在选项里、甚至不是标量）原样留下；参数组件的类型只收标量，这里按 ParamRecord 交过去，
 * 组件按 isAllowedParamValue 把它显示成「这个模型不支持」的警示芯片（Task 16），不在这里悄悄换掉。
 */
function asFormParams(params: Record<string, unknown>): ParamRecord {
  return params as ParamRecord;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** 显示值与写回同口径（服务端 image_form_values）：模型有张数时显示为 1，残留的旧值不会被判成不合法。 */
export function imageValueOf(model: ModelInfo, params: Record<string, unknown>): ImageParamsValue {
  const filled = fillParams(model, params);
  return { params: asFormParams("n" in filled ? { ...filled, n: 1 } : filled), seed: text(params.seed) };
}

export function imageParamsOf(model: ModelInfo, value: ImageParamsValue): Record<string, unknown> {
  const out: Record<string, unknown> = { ...value.params };
  if ("n" in model.supported_params) out.n = 1;
  if (model.supports_seed === true) out.seed = value.seed;
  return out;
}

function shotRows(raw: unknown, duration: unknown): MultiPromptRow[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((row, index) => {
      const r = (row ?? {}) as { id?: unknown; prompt?: unknown; duration?: unknown };
      return {
        id: typeof r.id === "string" && r.id ? r.id : `shot-${index + 1}`,
        prompt: text(r.prompt),
        duration: typeof r.duration === "number" ? r.duration : 1,
      };
    });
  }
  return [{ id: DEFAULT_SHOT_ID, prompt: "", duration: typeof duration === "number" ? duration : 5 }];
}

/** 分镜还是那条没动过的默认分镜。 */
function untouchedShots(shots: MultiPromptRow[]): boolean {
  return shots.length === 1 && shots[0].id === DEFAULT_SHOT_ID && shots[0].prompt === "";
}

export function videoValueOf(
  model: ModelInfo,
  params: Record<string, unknown>,
  videoBound: boolean,
  showShots: boolean,
): VideoParamsValue {
  // 显示值与写回同口径（服务端 video_form_values）：可灵参考类型显示为 feature
  const raw = fillParams(model, params);
  const filled = asFormParams("refer_type" in raw ? { ...raw, refer_type: "feature" } : raw);
  const withVoice = typeof params.voice_id === "string" ? { ...filled, voice_id: params.voice_id } : filled;
  const enabled = params.shots_enabled === true;
  return {
    params: withVoice,
    seed: text(params.seed),
    negativePrompt: text(params.negative_prompt),
    multiShot: { show: showShots || enabled, enabled, shots: shotRows(params.shots, filled.duration) },
    videoAssetId: videoBound ? VIDEO_BOUND : null,
  };
}

export function videoParamsOf(model: ModelInfo, value: VideoParamsValue): Record<string, unknown> {
  const out: Record<string, unknown> = { ...value.params };
  if ("refer_type" in model.supported_params) out.refer_type = "feature";
  if (model.supports_seed === true) out.seed = value.seed;
  if (model.supports_negative_prompt === true) out.negative_prompt = value.negativePrompt;
  if (model.supports_multi_shot === true) {
    out.shots_enabled = value.multiShot.enabled;
    if (value.multiShot.enabled || !untouchedShots(value.multiShot.shots)) {
      out.shots = value.multiShot.shots.map(({ id, prompt, duration }) => ({ id, prompt, duration }));
    }
  }
  return out;
}

export function voiceValueOf(model: ModelInfo, data: GenVoiceData): VoiceParamsValue {
  return canvasVoiceValue(model, { voice: data.voice_id, style: data.style, params: data.params });
}

export function voiceDataOf(model: ModelInfo, value: VoiceParamsValue): Pick<GenVoiceData, "voice_id" | "style" | "params"> {
  const tts = model.tts;
  const p = value.params;
  let style: string | null = null;
  if (tts && tts.emotions.length > 0) style = text(p.emotion) || null;
  else if (tts?.supports_emotion_control) style = text(p.emo_text).trim() ? text(p.emo_text) : null;
  const params: Record<string, unknown> = {};
  if (tts?.speed_range && typeof p.speed === "number") params.speed = p.speed;
  if (tts?.language_param && typeof p[tts.language_param] === "string") params[tts.language_param] = p[tts.language_param];
  return { voice_id: text(p.voice) || null, style, params };
}

/** 参数按键写（第一部分 C1）：只写变了的键，一次操作的几条 set 一起提交、一步撤销。 */
export function paramsDiffOps(nodeId: string, before: Record<string, unknown>, after: Record<string, unknown>): CanvasOp[] {
  return Object.entries(after)
    .filter(([key, value]) => !jsonEqual(before[key], value))
    .map(([key, value]) => ({ op: "set" as const, path: ["nodes", nodeId, "data", "params", key], value }));
}

export function voiceDataOps(
  nodeId: string,
  before: GenVoiceData,
  next: Pick<GenVoiceData, "voice_id" | "style" | "params">,
): CanvasOp[] {
  const ops: CanvasOp[] = [];
  if (before.voice_id !== next.voice_id) ops.push({ op: "set", path: ["nodes", nodeId, "data", "voice_id"], value: next.voice_id });
  if (before.style !== next.style) ops.push({ op: "set", path: ["nodes", nodeId, "data", "style"], value: next.style });
  ops.push(...paramsDiffOps(nodeId, before.params, next.params));
  return ops;
}
