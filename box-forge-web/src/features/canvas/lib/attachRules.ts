import type { CanvasModelCatalog, CanvasNode, CanvasNodeOf, CanvasSnapshot, GenVideoData, Media, Ref, VideoMode } from "../types";
import { outputMedia, REF_LIST_MAX } from "./connectionRules";
import { OCCUPIED, type AttachSlot, type OpsOrBlocked } from "./generateOps";
import type { GenerateNode } from "./generateNodes";
import { effectiveVideoMode, findImageSeries, findVideoSeries } from "./modelCatalog";
import { numberDuplicateNames } from "./nodeNames";
import { setDataOps } from "./opBuilders";
import { edgeOf } from "./refs";
import { REJECTION_MESSAGES } from "./rejectionMessages";
import { unboundEdgeIds } from "./upstream";

/** 添加入口：最多几件；reason 非空 = 置灰并说明原因（spec §6.4：模型上限在入口拦，写入规则只管静态 16 张）。 */
export interface AttachRule {
  limit: number;
  reason: string | null;
}

export const SLOT_MEDIA: Readonly<Record<AttachSlot, "image" | "video">> = {
  images: "image",
  first: "image",
  last: "image",
  refs: "image",
  ref_video: "video",
  edit_video: "video",
};

/** 视频各输入模式可用的位置（第一部分 C5，与后端 rules.VIDEO_SLOTS_BY_MODE 一致）。 */
export const MODE_SLOTS: Readonly<Record<VideoMode, readonly AttachSlot[]>> = {
  t2v: [],
  first: ["first"],
  first_last: ["first", "last"],
  reference: ["refs", "ref_video"],
  edit: ["edit_video"],
};

/** 文本生成节点「视频」栏：这个人一个能看视频的文本模型都没有时的说明。 */
export const NO_VIDEO_MODEL = "现在没有能看视频的文本模型可用";

/**
 * 这个位置眼下存在：文本节点有图片位和视频位，图片节点只有图片位；视频节点按当前模式。写入构造本身不查这个（Task 18），
 * 由浮层只在开着的位置上给入口，延迟落下的上传 / 选择再查一遍（选的过程中模式可能已经换了）。
 */
export function slotOpen(node: CanvasNode, slot: AttachSlot): boolean {
  if (node.type === "gen_text") return slot === "images" || slot === "ref_video";
  if (node.type === "gen_image") return slot === "images";
  if (node.type === "gen_video") return MODE_SLOTS[node.data.mode].includes(slot);
  return false;
}

function listRule(count: number, limit: number, noun: string): AttachRule {
  return { limit, reason: count >= limit ? `最多 ${limit} 张${noun}` : null };
}

const NO_SLOT = "当前输入模式没有这个位置";

export function attachRule(node: GenerateNode, slot: AttachSlot, catalog: CanvasModelCatalog | undefined): AttachRule {
  if (node.type === "gen_text" && slot === "ref_video") {
    // 当前模型不能看视频不在这里拦：加进来的同一次写入会换成能看的（spec 2026-10-12 K-V7）；一个能看的都没有才置灰
    if (catalog && !catalog.text.some((m) => m.video)) return { limit: 0, reason: NO_VIDEO_MODEL };
    return { limit: 1, reason: node.data.ref_video ? OCCUPIED : null };
  }
  if (node.type === "gen_voice" || (node.type !== "gen_video" && slot !== "images")) {
    return { limit: 0, reason: "这个节点不接收附件" };
  }
  if (node.type === "gen_text") {
    const entry = catalog?.text.find((m) => m.model_id === node.data.model_id);
    if (entry && !entry.vision) return { limit: 0, reason: "当前模型不能看图，换一个能看图的模型再添加" };
    return listRule(node.data.images.length, REF_LIST_MAX, "图片");
  }
  if (node.type === "gen_image") {
    const series = catalog && node.data.family_id ? findImageSeries(catalog, node.data.family_id) : undefined;
    // 系列缺带参考图的版本：可能模型本来没有，也可能你无权用那一个——不说死是哪种（与 Task 17 resolveNodeModel 同口径）
    if (series && !series.edit) return { limit: 0, reason: "当前模型现在不能带参考图使用，换一个模型再添加" };
    return listRule(node.data.images.length, Math.min(REF_LIST_MAX, series?.max_images || REF_LIST_MAX), "参考图");
  }
  if (slot === "images" || !slotOpen(node, slot)) return { limit: 0, reason: NO_SLOT };
  const data = node.data;
  const series = catalog && data.family_id ? findVideoSeries(catalog, data.family_id) : undefined;
  const entry = series ? effectiveVideoMode(series, data) : null;
  if (slot === "refs") return listRule(data.refs.length, Math.min(REF_LIST_MAX, entry?.max_images || REF_LIST_MAX), "参考图");
  if (slot === "ref_video" && entry && !entry.ref_video && !data.ref_video) {
    return { limit: 0, reason: "当前模型不接收参考视频" };
  }
  return { limit: 1, reason: data[slot] ? OCCUPIED : null };
}

export type PlaceSlot = Exclude<AttachSlot, "images">;

/** 视频节点各位置的叫法（浮层标题与「放进…」菜单同一套）。 */
export const PLACE_LABEL: Readonly<Record<PlaceSlot, string>> = {
  first: "首帧",
  last: "尾帧",
  refs: "参考图",
  ref_video: "参考视频",
  edit_video: "要修改的视频",
};

export const NO_PLACE = "当前模式没有能放它的位置，可以切换输入模式或移除";
/** 放不下的本机附件还不知道是图片还是视频（素材预览没取到）时的说明。 */
export const MEDIA_PENDING = "正在读取素材…";
/** 放不下的本机附件已经不可用（作品删除或不再可访问）时的说明。 */
export const MEDIA_GONE = "作品已删除，只能移除";

export interface PlaceOptions {
  options: Array<{ slot: PlaceSlot; label: string }>;
  /** options 为空时「放入」置灰的说明。 */
  reason: string | null;
}

/**
 * 「放不下的素材」能放进哪儿（spec §6.3）：当前模式里收这类媒体、还放得下的位置——与添加入口同一套规则
 * （attachRule：单个位置空着、参考图没到模型上限、模型收参考视频）。媒体还不知道（预览没取到）时不给位置。
 */
export function placeOptions(
  node: CanvasNodeOf<"gen_video">,
  media: Media | null,
  catalog: CanvasModelCatalog | undefined,
): PlaceOptions {
  const candidates = MODE_SLOTS[node.data.mode]
    .filter((slot): slot is PlaceSlot => slot !== "images" && SLOT_MEDIA[slot] === media)
    .map((slot) => ({ slot, rule: attachRule(node, slot, catalog) }));
  const options = candidates.filter(({ rule }) => rule.reason === null).map(({ slot }) => ({ slot, label: PLACE_LABEL[slot] }));
  if (options.length > 0) return { options, reason: null };
  if (candidates.length === 0) return { options, reason: NO_PLACE };
  if (candidates.every(({ rule }) => rule.reason === OCCUPIED)) {
    const names = candidates.map(({ slot }) => PLACE_LABEL[slot]);
    return { options, reason: `${names.join("和")}${names.length > 1 ? "都" : ""}已经有素材了，先移除再放入` };
  }
  return { options, reason: candidates.find(({ rule }) => rule.reason !== OCCUPIED)?.rule.reason ?? NO_PLACE };
}

export interface ConnectedChoice {
  edge: string;
  /** 上游节点名，同名的加序号（菜单里写「已接入：<名>」）。 */
  name: string;
}

/** 视频节点当前模式里开着的首帧 / 尾帧位置（「已接入」只给这两个位置）。 */
function frameSlotOf(node: CanvasNode | undefined, slot: AttachSlot): "first" | "last" | null {
  return node?.type === "gen_video" && (slot === "first" || slot === "last") && slotOpen(node, slot) ? slot : null;
}

/**
 * 首帧 / 尾帧空位能放的已接入图片连线（A-8）：放在另一个位置的、放不下的、连上却没放进任何位置的
 * （unboundEdgeIds），按首帧、尾帧、参考图、放不下的、没放进位置的顺序；只认终点是本节点、来源输出图片的连线。
 */
function connectedImageEdges(snapshot: CanvasSnapshot, nodeId: string, data: GenVideoData): string[] {
  const placed = [data.first, data.last, ...data.refs, ...data.overflow].flatMap((ref) => {
    const edge = edgeOf(ref);
    return edge ? [edge] : [];
  });
  return [...new Set([...placed, ...unboundEdgeIds(snapshot, nodeId)])].filter((id) => {
    const edge = snapshot.edges[id];
    return edge?.target === nodeId && outputMedia(snapshot.nodes[edge.source]) === "image";
  });
}

/**
 * 视频节点首帧 / 尾帧空位「添加」里的「已接入」一组（A-8）。位置已有素材、当前模式没有这个位置、不是首尾帧位置、
 * 不是视频节点时为空。参考图栏不给这一组：参考图是连线即放入，没有空位的概念。
 */
export function connectedImageChoices(snapshot: CanvasSnapshot, nodeId: string, slot: AttachSlot): ConnectedChoice[] {
  const node = snapshot.nodes[nodeId];
  const frame = frameSlotOf(node, slot);
  if (node?.type !== "gen_video" || !frame || node.data[frame] !== null) return [];
  const edges = connectedImageEdges(snapshot, nodeId, node.data);
  const names = numberDuplicateNames(edges.map((id) => snapshot.nodes[snapshot.edges[id].source].name));
  return edges.map((edge, index) => ({ edge, name: names[index] }));
}

/**
 * 把本节点已接入的一张图（连线 edgeId）放进首帧 / 尾帧空位：从原来的位置（另一个位置、参考图、放不下的）移过来，
 * 原处变空；连上却没放进位置的直接放入。一条整份 data 写入（拆开写会撞 ref_duplicate）。
 * 点选时按当前快照重查：位置被占、模式里没有这个位置、连线已经不在都拦下并说明原因。
 */
export function placeConnectedOps(snapshot: CanvasSnapshot, nodeId: string, edgeId: string, slot: AttachSlot): OpsOrBlocked {
  const node = snapshot.nodes[nodeId];
  if (node?.type !== "gen_video") return { ops: [] };
  const frame = frameSlotOf(node, slot);
  if (!frame) return { blocked: NO_SLOT };
  const data = node.data;
  if (data[frame] !== null) return { blocked: OCCUPIED };
  if (!connectedImageEdges(snapshot, nodeId, data).includes(edgeId)) return { blocked: REJECTION_MESSAGES.ref_not_connected };
  const isIt = (ref: Ref | null) => edgeOf(ref) === edgeId;
  const next: GenVideoData = {
    ...data,
    first: isIt(data.first) ? null : data.first,
    last: isIt(data.last) ? null : data.last,
    refs: data.refs.filter((ref) => !isIt(ref)),
    overflow: data.overflow.filter((ref) => !isIt(ref)),
  };
  return { ops: setDataOps(nodeId, { ...next, [frame]: { edge: edgeId } }) };
}

/** 一列素材的 React key：连线按连线 id；同一件附件可以放两次（写入规则只要求连线不重复），重复的按出现次数区分。 */
export function refListKeys(refs: readonly Ref[]): string[] {
  const seen = new Map<string, number>();
  return refs.map((ref) => {
    const base = "edge" in ref ? `edge:${ref.edge}` : `asset:${ref.asset}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}#${count}`;
  });
}
