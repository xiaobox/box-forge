import type { ModelInfo } from "../api";

const NIL_ASSET_ID = "00000000-0000-0000-0000-000000000000";

function hasReferenceAssetId(assetId: string | null): boolean {
  const value = assetId?.trim();
  return Boolean(value && value !== NIL_ASSET_ID);
}

/** Metadata 定义跨图/视频槽位的「至少一项」约束；音频不能满足此要求。 */
export function getRequiredReferenceMediaError(
  selectedModel: ModelInfo | undefined,
  inputAssetIds: readonly (string | null)[],
  videoAssetId: string | null,
): string | null {
  if (selectedModel?.requires_reference_media !== true) return null;
  const imageCapacity = (selectedModel.image_input_slots ?? []).reduce(
    (total, slot) => total + Math.max(1, slot.max_count),
    0,
  );
  const hasImage = inputAssetIds.slice(0, imageCapacity).some(hasReferenceAssetId);
  const hasVideo = (selectedModel.video_input_slots?.length ?? 0) > 0 &&
    hasReferenceAssetId(videoAssetId);
  return hasImage || hasVideo ? null : "请至少提供 1 张参考图或 1 段参考视频";
}

/** t2v/i2v 模型策略派生：把「UI 隐藏哪些 chip / 警告 / 模式」与「submit 时 payload
 *  omit / include 哪些字段」收成同一份纯函数 + 共享常量，杜绝 PromptForm（UI）与
 *  buildVideoRequest（payload）各算一份导致的漂移（Kling-O3 base 模式、Vidu LipSync 等
 *  历史踩过的同步坑）。 */

export const VIDU_LIP_SYNC_MODEL_ID = "Vidu/LipSync";
export const SORA2_I2V_MODEL_ID = "OpenAI/Sora2-I2V";
export const VIDU_START_END_MODEL_ID = "Vidu/StartEnd2Video";
export const VIDU_IMAGE_TO_VIDEO_MODEL_ID = "Vidu/ImageToVideo";
export const VIDU_Q3_PRO_SUB_MODEL = "viduq3-pro";
const SEEDANCE_MODEL_ID_PREFIX = "doubao-seedance-";

/** video toggle 字段：不进 generic param chip，移到 video section 旁专门渲染（spec §6.2）。 */
export const VIDEO_TOGGLE_PARAMS: ReadonlySet<string> = new Set([
  "refer_type",
  "keep_original_sound",
]);

/** base 模式（refer_type=base，输出与原视频等长等比）：上游忽略 → UI 隐藏 + payload 删除（doc §3.3）。 */
export const BASE_MODE_HIDDEN_PARAMS: ReadonlySet<string> = new Set(["aspect_ratio", "duration"]);

/** Vidu LipSync 音频驱动：speed / volume 不生效 → UI 隐藏 + payload 删除。 */
export const LIPSYNC_AUDIO_HIDDEN_PARAMS: ReadonlySet<string> = new Set(["speed", "volume"]);

/** 有 video 参考时 sound 被 builder last-mile 强锁 off → UI 隐藏避免语义冲突（payload 直接发 off）。 */
export const VIDEO_PRESENT_HIDDEN_PARAMS: ReadonlySet<string> = new Set(["sound"]);

export function isViduLipSync(model: ModelInfo | undefined): boolean {
  return model?.model_id === VIDU_LIP_SYNC_MODEL_ID;
}

/** Sora2 i2v（已下线隐藏，历史作品回填仍可能命中）：参考图尺寸须等于 size 参数。 */
export function isSora2I2V(model: ModelInfo | undefined): model is ModelInfo {
  return model?.model_id === SORA2_I2V_MODEL_ID;
}

/** Vidu 首尾帧：两张图尺寸须配对（比例 0.8–1.25），提交前与选图即时都校验。 */
export function isViduStartEnd(model: ModelInfo | undefined): model is ModelInfo {
  return model?.model_id === VIDU_START_END_MODEL_ID;
}

/** Vidu 图生视频：reuse 回填时显式保留 voice_id（VoiceSelect 302 音色不进 supported_params）。 */
export function isViduImageToVideo(model: ModelInfo | undefined): model is ModelInfo {
  return model?.model_id === VIDU_IMAGE_TO_VIDEO_MODEL_ID;
}

/** Seedance 全系（1.5 / 2.0 / r2v）：提示词里的「N 秒」会被上游优先当成时长。 */
export function isSeedanceModel(model: ModelInfo | undefined): model is ModelInfo {
  return model?.model_id.startsWith(SEEDANCE_MODEL_ID_PREFIX) ?? false;
}

/** Vidu q3-pro 子模型：上游强制 audio=true 不可关、voice_id 不生效。 */
export function isViduQ3Pro(params: Record<string, unknown>): boolean {
  return params.vidu_model === VIDU_Q3_PRO_SUB_MODEL;
}

/**
 * Kling-O 系全能视频参考模型：参考视频分支里的 Kling 专属语义（dur≤10、图≤4、
 * sound 强制 off、video_list item 带 refer_type / keep_original_sound）只对它生效。
 * 2026-08-31 教训：这段语义曾对「任何有 video slot 的模型」生效，wan3.0-r2v
 * （duration 到 15 / 参考图到 10 张且不与视频合计）被误拦；wan2.7-r2v 此前因
 * 参数域恰好落在 Kling 约束内而侥幸无伤。H3-R2V 当年正是为避开这段才不声明
 * VideoSlot（spec 2026-08-06 §6.5 否决记录）。
 */
export function isKlingOmniVideo(model: ModelInfo | undefined): boolean {
  return model?.model_id.startsWith("Kling-O") ?? false;
}

/**
 * Vidu 音色下拉（voice_id）显示条件：**仅 Vidu 系**且声明了 audio、audio=true、
 * 非 q3-pro（doc「audio=true 时 voice_id 才生效」「q3 系 voice_id 不生效」）。
 * 历史条件只查「声明了 audio」——2026-08-31 wan3.0 也带 audio 键且默认开，
 * Vidu 专属音色下拉被误挂到万相表单（生产 bug），故收紧到 model_id 前缀。
 */
export function showsViduVoiceSelect(
  model: ModelInfo | undefined,
  params: Record<string, unknown>,
): boolean {
  if (!model?.model_id.startsWith("Vidu/")) return false;
  if (model.supported_params.audio === undefined) return false;
  if (isViduQ3Pro(params)) return false;
  return params.audio === true;
}

export function videoSlotPickerKey(modelId: string, slotKey: string): string {
  // 不同模型会复用 reference_video 这个 slot key；把 model 纳入 key，确保切换
  // 模型后 <video> 重挂载并按新模型约束重新触发 loadedmetadata 校验。
  return `${modelId}:${slotKey}`;
}

/** Seedance 2.0 的非首尾帧模式以及 MiniMax-H3-R2V 支持参考媒体。 */
export function isRefMediaUrlCompat(model: ModelInfo | undefined): boolean {
  if (!model) return false;
  if (model.model_id === "MiniMax-H3-R2V") return true;
  if (!model.model_id.startsWith("doubao-seedance-2-0")) return false;
  return !(model.image_input_slots ?? []).some((s) => s.key === "image" || s.key === "image_tail");
}

export interface T2VModelPolicy {
  isLipSync: boolean;
  isLipSyncAudioMode: boolean;
  supportsVideoSlot: boolean;
  referType: string;
  /** 模型静态、不依赖 videoAssetId：video_input_slots 中存在 required 槽（如
   *  wan2.7-videoedit）。与下面 Kling base 模式互斥，防止两种「编辑」语义重叠。 */
  isEditModel: boolean;
  /** Kling-O3 base 模式：有 video slot + 已上传 video + refer_type=base（原「视频编辑」
   *  字段，改名区分于下方的 isEditModel）。isEditModel 为真时恒 false——两者是不同的
   *  编辑形态。 */
  isKlingBaseMode: boolean;
  /** 编辑模型的输入视频由 provider 在 worker 侧下载后 base64 内联提交（gemini-omni
   *  interactions 协议），不依赖 URL 公网可达 → 本地 dev（minio host）也放行；
   *  wan 系编辑模型仍需上游回拉公网 URL，本地拦截保留。 */
  editVideoFetchedByProvider: boolean;
  supportsRefMediaUrls: boolean;
  /** wan2.7-r2v：prompt 可用 Image 1 / Video 1 引用参考素材（上游 doc 语法），表单显示一行提示。 */
  showsMediaRefHint: boolean;
  /** wan2.7-r2v：可选主角色声音参考（media[0].reference_voice）；判定同源单一来源。 */
  showsVoiceRefPicker: boolean;
}

export interface DeriveT2VModelPolicyInput {
  selectedModel: ModelInfo | undefined;
  params: Record<string, string | number | boolean>;
  videoAssetId: string | null;
}

/** 从 (model, params, videoAssetId) 派生 t2v 模型策略。纯函数：UI 与 payload 都调它，保证同源。 */
export function deriveT2VModelPolicy({
  selectedModel,
  params,
  videoAssetId,
}: DeriveT2VModelPolicyInput): T2VModelPolicy {
  const isLipSync = isViduLipSync(selectedModel);
  const isLipSyncAudioMode = isLipSync && String(params.lip_sync_mode ?? "text") === "audio";
  const supportsVideoSlot = (selectedModel?.video_input_slots?.length ?? 0) > 0;
  const referType = String(params.refer_type ?? "feature");
  const isEditModel = (selectedModel?.video_input_slots ?? []).some((s) => s.required);
  const isKlingBaseMode =
    supportsVideoSlot && !!videoAssetId && referType === "base" && !isEditModel;
  const editVideoFetchedByProvider =
    isEditModel && (selectedModel?.model_id.startsWith("gemini-omni") ?? false);
  // wan3.0-r2v 的「图1 / 视频1」指代语法同款（doc 全能参考模式），共享提示行；
  // reference_voice 是 wan2.7 media item 专属字段，wan3.0 不扩。
  const showsMediaRefHint =
    selectedModel?.model_id === "wan2.7-r2v" || selectedModel?.model_id === "wan3.0-r2v";
  const showsVoiceRefPicker = selectedModel?.model_id === "wan2.7-r2v";
  return {
    isLipSync,
    isLipSyncAudioMode,
    supportsVideoSlot,
    referType,
    isEditModel,
    isKlingBaseMode,
    editVideoFetchedByProvider,
    supportsRefMediaUrls: isRefMediaUrlCompat(selectedModel),
    showsMediaRefHint,
    showsVoiceRefPicker,
  };
}

/** generic param chip 是否应隐藏。与 buildVideoRequest 的 omit 决策同源——改这里两边一起变。 */
export function isGenericParamChipHidden(
  key: string,
  policy: T2VModelPolicy,
  videoAssetId: string | null,
): boolean {
  if (VIDEO_TOGGLE_PARAMS.has(key)) return true;
  if (policy.isLipSyncAudioMode && LIPSYNC_AUDIO_HIDDEN_PARAMS.has(key)) return true;
  if (policy.supportsVideoSlot && videoAssetId && VIDEO_PRESENT_HIDDEN_PARAMS.has(key)) return true;
  if (policy.isKlingBaseMode && BASE_MODE_HIDDEN_PARAMS.has(key)) return true;
  return false;
}
