import type { ModelInfo } from "../../../lib/types";
import { deriveTtsDefaultParams } from "../../../shared/generation-params/lib/ttsVoice";
import type {
  CanvasNode,
  CanvasOp,
  CanvasSnapshot,
  CanvasVideoSeries,
  GenImageData,
  GenVideoData,
  GenVoiceData,
  Media,
  Ref,
  VideoMode,
} from "../types";
import { effectiveVideoMode } from "./modelCatalog";
import { deleteElementsOps, setDataOps } from "./opBuilders";
import { imageParamsOf, imageValueOf, videoParamsOf, videoValueOf } from "./paramsBridge";
import { edgeOf } from "./refs";

/**
 * 生成节点浮层里的写入构造（第一部分 C1 / C5）：每个函数对应一次用户操作，结果整批交给一次 commit（一步撤销）。
 * 动槽位的操作（换视频系列、换模式、首尾互换、放入某位、附件增删）一律发一条整份 data 的 set——服务端逐条校验，
 * 拆开写的中间态会被 ref_duplicate / mode_slot_conflict 拒掉；参数按键写（paramsBridge.paramsDiffOps）。
 */

export type OpsOrBlocked = { ops: CanvasOp[] } | { blocked: string };
export type AttachSlot = "images" | "first" | "last" | "refs" | "ref_video" | "edit_video";

/** 单个位置已有素材时的说明（添加入口 attachRules 用同一句）。 */
export const OCCUPIED = "这个位置已经有素材了";

/** 视频节点里所有放了图片的位置，按「首帧、尾帧、参考图」顺序（模式切换时按这个顺序编号 / 填充）。 */
export function imageRefsOf(data: GenVideoData): Ref[] {
  return [data.first, data.last, ...data.refs].filter((ref): ref is Ref => ref !== null);
}

/** 当前模式下参考视频位或编辑视频位上有没有视频（参数组件据此显示可灵保留原声等）。 */
export function videoHasBoundVideo(data: GenVideoData): boolean {
  return (data.mode === "reference" && data.ref_video !== null) || (data.mode === "edit" && data.edit_video !== null);
}

export function setTextModelOps(nodeId: string, modelId: string): CanvasOp[] {
  return [{ op: "set", path: ["nodes", nodeId, "data", "model_id"], value: modelId }];
}

/** 换语音模型：音色不在新模型的音色表里换成默认；声音要求按新模型能力保留或清空；只留新模型有的语速 / 语言。 */
export function setVoiceModelOps(nodeId: string, data: GenVoiceData, model: ModelInfo): CanvasOp[] {
  return setDataOps(nodeId, voiceModelData(data, model));
}

/** 选了这个语音模型之后的节点数据（换模型与新建节点的默认模型共用）。 */
export function voiceModelData(data: GenVoiceData, model: ModelInfo): GenVoiceData {
  const tts = model.tts;
  const defaults = tts ? deriveTtsDefaultParams(tts, model.default_params ?? {}) : {};
  const voice =
    data.voice_id && tts?.voices.some((v) => v.voice_id === data.voice_id)
      ? data.voice_id
      : typeof defaults.voice === "string"
        ? defaults.voice
        : null;
  let style: string | null = null;
  if (data.style && tts) {
    if (tts.emotions.length > 0) style = tts.emotions.includes(data.style) ? data.style : null;
    else if (tts.supports_emotion_control) style = data.style;
  }
  const params: Record<string, unknown> = {};
  if (tts?.speed_range && typeof data.params.speed === "number") {
    const [lo, hi] = tts.speed_range;
    params.speed = Math.min(hi, Math.max(lo, data.params.speed));
  }
  const langKey = tts?.language_param;
  const lang = langKey ? data.params[langKey] : undefined;
  if (tts && langKey && typeof lang === "string" && tts.languages.includes(lang)) params[langKey] = lang;
  return { ...data, model_id: model.model_id, voice_id: voice, style, params };
}

/**
 * 换图片系列：保留全部参数（不认识的留着不显示），补齐新模型缺的键、张数改回画布固定的 1；不合法的取值保留待用户改
 * （spec §6.4）。图片节点没有槽位规则，family_id 与 params 分两条写，单看每条都合规。
 */
export function setImageSeriesOps(nodeId: string, data: GenImageData, seriesId: string, model: ModelInfo | undefined): CanvasOp[] {
  const { family_id, params } = imageSeriesData(data, seriesId, model);
  return [
    { op: "set", path: ["nodes", nodeId, "data", "family_id"], value: family_id },
    { op: "set", path: ["nodes", nodeId, "data", "params"], value: params },
  ];
}

/** 选了这个图片系列之后变的两项（换系列与新建节点的默认模型共用）；model 是按有无参考图用到的那个具体模型。 */
export function imageSeriesData(
  data: GenImageData,
  seriesId: string,
  model: ModelInfo | undefined,
): Pick<GenImageData, "family_id" | "params"> {
  const params = model ? { ...data.params, ...imageParamsOf(model, imageValueOf(model, data.params)) } : data.params;
  return { family_id: seriesId, params };
}

/** D6：首帧 ↔ 首尾帧（尾帧为空）按系列能力等价换名；其余模式原样保留（不兼容时由运行前检查报出）。 */
function equivalentMode(series: CanvasVideoSeries, data: GenVideoData): VideoMode {
  if (series.modes.some((m) => m.mode === data.mode)) return data.mode;
  const effective = effectiveVideoMode(series, data);
  return effective ? effective.mode : data.mode;
}

/** 换视频系列：保留模式与全部素材（spec §6.3），只做 D6 的等价换名；参数补齐、参考类型改回 feature。一条整份 data 写入。 */
export function setVideoSeriesOps(
  nodeId: string,
  data: GenVideoData,
  series: CanvasVideoSeries,
  models: ReadonlyMap<string, ModelInfo>,
): CanvasOp[] {
  return setDataOps(nodeId, videoSeriesData(data, series, models));
}

/** 选了这个视频系列之后的节点数据（换系列与新建节点的默认模型共用）。 */
export function videoSeriesData(data: GenVideoData, series: CanvasVideoSeries, models: ReadonlyMap<string, ModelInfo>): GenVideoData {
  const mode = equivalentMode(series, data);
  const renamed = { ...data, mode };
  const entry = effectiveVideoMode(series, renamed);
  const model = entry ? models.get(entry.model_id) : undefined;
  const params = model
    ? { ...data.params, ...videoParamsOf(model, videoValueOf(model, data.params, videoHasBoundVideo(renamed), false)) }
    : data.params;
  return { ...renamed, family_id: series.id, params };
}

/**
 * 换输入模式（第一部分 C5）：图片按首、尾、参考图的顺序编号 / 填充；超过首帧 / 首尾帧容量拦截（不截断、不隐藏）；
 * 视频在参考视频位 / 编辑视频位 / 放不下之间移动；从放不下里取回能放的视频。一条整份 data 的写入。
 * 模型能力（参考图张数上限、收不收参考视频）不在这里拦：切系列也保留素材（spec §6.3），统一由运行前检查报出。
 */
export function setVideoModeOps(
  nodeId: string,
  data: GenVideoData,
  mode: VideoMode,
  mediaOf: (ref: Ref) => Media | null,
): OpsOrBlocked {
  if (data.mode === mode) return { ops: [] };
  const images = data.mode === "reference" ? data.refs : [data.first, data.last].filter((ref): ref is Ref => ref !== null);
  const allImages = imageRefsOf(data);
  const currentVideo = data.ref_video ?? data.edit_video ?? null;
  const video = currentVideo ?? data.overflow.find((ref) => mediaOf(ref) === "video") ?? null;
  const overflowRest = data.overflow.filter((ref) => ref !== video);
  const base: GenVideoData = { ...data, mode, first: null, last: null, refs: [], ref_video: null, edit_video: null };

  // 新模式不收视频：当前位置上的视频进「放不下」（阻止运行，待用户移除或换回）；放不下里原有的保持原样
  const parkVideo = (next: GenVideoData): GenVideoData =>
    currentVideo ? { ...next, overflow: [...overflowRest, currentVideo] } : { ...next, overflow: data.overflow };

  switch (mode) {
    case "t2v":
      if (allImages.length > 0) return { blocked: "文生视频不接收图片，先移除图片" };
      return { ops: setDataOps(nodeId, parkVideo(base)) };
    case "edit":
      if (allImages.length > 0) return { blocked: "视频编辑不接收图片，先移除图片" };
      return { ops: setDataOps(nodeId, { ...base, edit_video: video, overflow: overflowRest }) };
    case "first":
      if (images.length > 1) return { blocked: "先移除多余图片（首帧最多 1 张）" };
      return { ops: setDataOps(nodeId, parkVideo({ ...base, first: images[0] ?? null })) };
    case "first_last": {
      if (images.length > 2) return { blocked: "先移除多余图片（首尾帧最多 2 张）" };
      const [first = null, last = null] = data.mode === "reference" ? images : [data.first, data.last];
      return { ops: setDataOps(nodeId, parkVideo({ ...base, first, last })) };
    }
    case "reference":
      return { ops: setDataOps(nodeId, { ...base, refs: images, ref_video: video, overflow: overflowRest }) };
  }
}

export function swapFirstLastOps(nodeId: string, data: GenVideoData): CanvasOp[] {
  if (!data.first || !data.last) return [];
  return setDataOps(nodeId, { ...data, first: data.last, last: data.first });
}

/** 把「放不下的素材」里第 index 个放进某个位置（位置已有素材时拦）。 */
export function placeOverflowOps(
  nodeId: string,
  data: GenVideoData,
  index: number,
  slot: "first" | "last" | "refs" | "ref_video" | "edit_video",
): OpsOrBlocked {
  const ref = data.overflow[index];
  if (!ref) return { ops: [] };
  const overflow = data.overflow.filter((_, i) => i !== index);
  if (slot === "refs") return { ops: setDataOps(nodeId, { ...data, refs: [...data.refs, ref], overflow }) };
  if (data[slot] !== null) return { blocked: OCCUPIED };
  return { ops: setDataOps(nodeId, { ...data, [slot]: ref, overflow }) };
}

/** 加一件本机附件（上传或从作品里选）；limit 是这个位置的张数上限（模型能力或静态上限）。 */
export function attachAssetOps(nodeId: string, node: CanvasNode, slot: AttachSlot, assetId: string, limit: number): OpsOrBlocked {
  const ref: Ref = { asset: assetId };
  if (node.type === "gen_text" && slot === "ref_video") {
    if (node.data.ref_video) return { blocked: OCCUPIED };
    return { ops: setDataOps(nodeId, { ...node.data, ref_video: ref }) };
  }
  if (node.type === "gen_text" || node.type === "gen_image") {
    if (slot !== "images") return { ops: [] };
    // 与 attachRule（Task 20）同一套说法：文本节点叫「图片」，图片节点叫「参考图」
    if (node.data.images.length >= limit) return { blocked: `最多 ${limit} 张${node.type === "gen_text" ? "图片" : "参考图"}` };
    return { ops: setDataOps(nodeId, { ...node.data, images: [...node.data.images, ref] }) };
  }
  if (node.type !== "gen_video" || slot === "images") return { ops: [] };
  const data = node.data;
  if (slot === "refs") {
    if (data.refs.length >= limit) return { blocked: `最多 ${limit} 张参考图` };
    return { ops: setDataOps(nodeId, { ...data, refs: [...data.refs, ref] }) };
  }
  if (data[slot] !== null) return { blocked: OCCUPIED };
  return { ops: setDataOps(nodeId, { ...data, [slot]: ref }) };
}

export type RefSlot = AttachSlot | "overflow";

function refAt(data: Record<string, unknown>, slot: RefSlot, index: number): Ref | null {
  const value = data[slot];
  if (Array.isArray(value)) return (value[index] as Ref | undefined) ?? null;
  return (value as Ref | null) ?? null;
}

/** 移除一个位置上的素材：本机附件从 data 里拿掉（一条整份 data 写入）；上游连线直接断开（连带解绑，可撤销）。 */
export function removeRefOps(snapshot: CanvasSnapshot, nodeId: string, slot: RefSlot, index: number): CanvasOp[] {
  const node = snapshot.nodes[nodeId];
  if (!node) return [];
  const data = node.data as unknown as Record<string, unknown>;
  const ref = refAt(data, slot, index);
  if (!ref) return [];
  const edge = edgeOf(ref);
  if (edge) return deleteElementsOps(snapshot, [], [edge]);
  const value = data[slot];
  const next = Array.isArray(value) ? value.filter((_, i) => i !== index) : null;
  return [{ op: "set", path: ["nodes", nodeId, "data"], value: { ...data, [slot]: next } }];
}

/** 上游文字的拼接顺序（spec §6.5「按输入区展示并保存的顺序」）：往前 / 往后挪一位；到头不动。 */
export function moveTextOps(nodeId: string, data: { text_order: string[] }, edgeId: string, delta: -1 | 1): CanvasOp[] {
  const index = data.text_order.indexOf(edgeId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= data.text_order.length) return [];
  const order = [...data.text_order];
  [order[index], order[target]] = [order[target], order[index]];
  return [{ op: "set", path: ["nodes", nodeId, "data", "text_order"], value: order }];
}
