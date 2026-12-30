import type { CanvasEdge, CanvasNode, CanvasSnapshot, Media, NodeDataMap, NodeType, VideoMode } from "../types";
import { createNode, NODE_SPECS, TOOLBAR_ORDER } from "./nodeRegistry";
import { assetOf } from "./refs";

/**
 * 与后端 app/canvas/rules.py edge_problem 同序同义（原因码见 rejectionMessages.ts）。
 * 唯一的例外是末尾的 too_many_texts：服务端收下这条连线、却会以 bad_data 拒掉随后那条超长的 text_order 写入，
 * 留下「连上了却不在拼接顺序里」的连线，所以前端先拦下（只在拖线提示里用，不是服务端原因码）。
 * 只管「新连线」：上传 / 资源库只有媒体类型未知（选素材之前的资源库节点、套用时原节点就没有文件的空上传节点，含它
 * 重新选文件上传中）时不能连出（source_not_ready）；记着媒体类型的空节点（套用模版带来的、工具栏 / 拖入新建后上传中的）
 * 可以连出，类型按记下的媒体判断（第 4 批 §7.3）。服务端对已有连线的复查
 * （目标改模式、来源换素材或清空）同口径、不因来源未选素材而拒；前端没有已有连线的复查，资源库换作品时由作品选择
 * 弹窗只开同类页签兜底。
 */
export type ConnectionProblem =
  | "bad_edge"
  | "self_loop"
  | "note_no_edges"
  | "no_input"
  | "source_not_ready"
  | "not_accepted"
  | "video_no_audio"
  | "video_t2v_no_image"
  | "video_edit_no_image"
  | "video_mode_no_video"
  | "duplicate_edge"
  | "cycle"
  | "video_slots_full"
  | "too_many_images"
  | "too_many_texts";

/** 生成节点图片占用的上限（与服务端 rules.REF_LIST_MAX 同值）。 */
export const REF_LIST_MAX = 16;
/** 生成节点上游文本拼接顺序的上限（与服务端 rules.TEXT_ORDER_MAX 同值）。 */
export const TEXT_ORDER_MAX = 200;
/** 视频节点首帧 / 首尾帧模式的图片容量（与服务端 MODE_IMAGE_CAP 同值）。 */
export const MODE_IMAGE_CAP: Partial<Record<VideoMode, number>> = { first: 1, first_last: 2 };

const FIXED_OUTPUT: Partial<Record<NodeType, Media>> = {
  text: "text",
  dropdown: "text",
  gen_text: "text",
  gen_image: "image",
  gen_video: "video",
  gen_voice: "audio",
};

/** 各类节点可接收的上游媒体；真源是节点表 NODE_SPECS.accepts（非生成节点为空）。 */
export const ACCEPTS: Readonly<Record<NodeType, readonly Media[]>> = Object.fromEntries(
  Object.values(NODE_SPECS).map((spec) => [spec.type, spec.accepts]),
) as Record<NodeType, readonly Media[]>;

export function outputMedia(node: CanvasNode | undefined): Media | null {
  if (!node) return null;
  if (node.type === "upload" || node.type === "library") return node.data.media;
  return FIXED_OUTPUT[node.type] ?? null;
}

/**
 * 能不能新连出：上传 / 资源库记着媒体类型就能（素材可以还没有：套用模版带来的空节点、工具栏 / 拖入新建后上传中），
 * 连线类型按记下的媒体判断；媒体类型未知（选素材之前的资源库节点、套用时原节点就没有文件的空上传节点，含它重新选文件
 * 上传中）时不能。与服务端 _input_problem 的 source_not_ready 同口径（第 4 批 §7.3）。
 */
export function isSourceReady(node: CanvasNode | undefined): boolean {
  if (!node) return false;
  if (node.type === "upload" || node.type === "library") return node.data.media !== null;
  return true;
}

export function reaches(edges: Record<string, CanvasEdge>, start: string, goal: string): boolean {
  const next = new Map<string, string[]>();
  for (const edge of Object.values(edges)) {
    const list = next.get(edge.source) ?? [];
    list.push(edge.target);
    next.set(edge.source, list);
  }
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === goal) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(next.get(current) ?? []));
  }
  return false;
}

export function connectionProblem(
  snapshot: CanvasSnapshot,
  sourceId: string,
  targetId: string,
): ConnectionProblem | null {
  const source = snapshot.nodes[sourceId];
  const target = snapshot.nodes[targetId];
  if (!source || !target) return "bad_edge";
  if (sourceId === targetId) return "self_loop";
  if (source.type === "note" || target.type === "note") return "note_no_edges";
  // 快照里万一出现未知类型（脏数据）时按「不接收」处理，与后端 _accepted_inputs 一致
  const accepted = ACCEPTS[target.type] ?? [];
  if (accepted.length === 0) return "no_input";
  if (!isSourceReady(source)) return "source_not_ready";
  const media = outputMedia(source);
  if (media === null || !accepted.includes(media)) {
    return target.type === "gen_video" && media === "audio" ? "video_no_audio" : "not_accepted";
  }
  if (target.type === "gen_video") {
    if (media === "image" && target.data.mode === "t2v") return "video_t2v_no_image";
    if (media === "image" && target.data.mode === "edit") return "video_edit_no_image";
    if (media === "video" && target.data.mode !== "reference" && target.data.mode !== "edit") {
      return "video_mode_no_video";
    }
  }
  for (const edge of Object.values(snapshot.edges)) {
    if (edge.source === sourceId && edge.target === targetId) return "duplicate_edge";
  }
  if (reaches(snapshot.edges, targetId, sourceId)) return "cycle";
  return capacityProblem(snapshot, target, targetId, media);
}

function parkedEdges(node: CanvasNode): Set<string> {
  if (node.type !== "gen_video") return new Set();
  return new Set(node.data.overflow.flatMap((ref) => ("edge" in ref ? [ref.edge] : [])));
}

function isAssetRef(ref: unknown): boolean {
  return assetOf(ref) !== null;
}

function assetRefs(data: Record<string, unknown>, single: readonly string[], lists: readonly string[]): number {
  let count = single.filter((key) => isAssetRef(data[key])).length;
  for (const key of lists) {
    const refs = data[key];
    if (Array.isArray(refs)) count += refs.filter(isAssetRef).length;
  }
  return count;
}

function edgesInUse(snapshot: CanvasSnapshot, nodeId: string, media: Media, skipEdge?: string): number {
  const node = snapshot.nodes[nodeId];
  const parked = node ? parkedEdges(node) : new Set<string>();
  return Object.entries(snapshot.edges).filter(
    ([id, edge]) =>
      id !== skipEdge && edge.target === nodeId && !parked.has(id) && outputMedia(snapshot.nodes[edge.source]) === media,
  ).length;
}

/** 节点占用的图片：没放进「放不下的素材」的图片连线 + 槽位里的本机附件（与服务端 images_in_use 同口径）。 */
export function imagesInUse(snapshot: CanvasSnapshot, nodeId: string, skipEdge?: string): number {
  const node = snapshot.nodes[nodeId];
  if (!node) return 0;
  const data = node.data as unknown as Record<string, unknown>;
  return edgesInUse(snapshot, nodeId, "image", skipEdge) + assetRefs(data, ["first", "last"], ["images", "refs"]);
}

/** 节点占用的视频：视频节点的参考 / 编辑视频位，文本生成节点的视频位（与服务端 videos_in_use 同口径）。 */
export function videosInUse(snapshot: CanvasSnapshot, nodeId: string, skipEdge?: string): number {
  const node = snapshot.nodes[nodeId];
  if (!node) return 0;
  const data = node.data as unknown as Record<string, unknown>;
  return edgesInUse(snapshot, nodeId, "video", skipEdge) + assetRefs(data, ["ref_video", "edit_video"], []);
}

/**
 * 新连线占不占得下（服务端 _capacity_problem）：首帧 / 首尾帧按模式容量，其余图片按 16 张；视频（视频节点与文本生成节点）只能有一段。
 * 文本按拼接顺序的上限（前端多拦的一条，见 ConnectionProblem 的说明）。
 */
function capacityProblem(snapshot: CanvasSnapshot, target: CanvasNode, targetId: string, media: Media): ConnectionProblem | null {
  if (media === "image" && (target.type === "gen_text" || target.type === "gen_image" || target.type === "gen_video")) {
    const inUse = imagesInUse(snapshot, targetId);
    const cap = target.type === "gen_video" ? MODE_IMAGE_CAP[target.data.mode] : undefined;
    if (cap !== undefined && inUse >= cap) return "video_slots_full";
    if (inUse >= REF_LIST_MAX) return "too_many_images";
  }
  if (media === "video" && (target.type === "gen_video" || target.type === "gen_text") && videosInUse(snapshot, targetId) >= 1) {
    return "video_slots_full";
  }
  if (media === "text" && "text_order" in target.data && target.data.text_order.length >= TEXT_ORDER_MAX) {
    return "too_many_texts";
  }
  return null;
}

/** 拖到空白处新建节点时带的初始数据：视频节点从图片拖出用首尾帧、从视频拖出用视频编辑（spec §6.3 模式由用户选，这里只给能连上的起点）。 */
export function newNodeDataFor(type: NodeType, sourceMedia: Media | null): Partial<NodeDataMap[NodeType]> {
  if (type !== "gen_video") return {};
  if (sourceMedia === "image") return { mode: "first_last" };
  if (sourceMedia === "video") return { mode: "edit" };
  return {};
}

const PROBE_ID = "__probe__";

/** 从 source 拖到空白处时，新建后能直接连上的节点类型（按工具栏顺序）。 */
export function compatibleNewNodeTypes(snapshot: CanvasSnapshot, sourceId: string): NodeType[] {
  if (!snapshot.nodes[sourceId]) return [];
  return TOOLBAR_ORDER.filter((type) => {
    const probe: CanvasSnapshot = {
      nodes: {
        ...snapshot.nodes,
        [PROBE_ID]: createNode(type, { x: 0, y: 0 }, "probe", newNodeDataFor(type, outputMedia(snapshot.nodes[sourceId]))),
      },
      edges: snapshot.edges,
    };
    return connectionProblem(probe, sourceId, PROBE_ID) === null;
  });
}
