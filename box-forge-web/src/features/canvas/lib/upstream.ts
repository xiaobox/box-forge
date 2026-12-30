import type { CanvasNode, CanvasSnapshot, Media } from "../types";
import { ACCEPTS, outputMedia } from "./connectionRules";
import { numberDuplicateNames } from "./nodeNames";
import { MEDIA_LABEL } from "./nodeRegistry";
import { edgeOf } from "./refs";
import { upstreamCountsOf } from "./upstreamIndex";

const ORDER: readonly Media[] = ["text", "image", "video", "audio"];

export function upstreamCounts(snapshot: CanvasSnapshot, nodeId: string): Record<Media, number> {
  return { ...upstreamCountsOf(snapshot, nodeId) };
}

/** 量词：文字按「段」，图片按「张」，视频 / 音频按「段」。 */
const UNIT: Record<Media, string> = { text: "段", image: "张", video: "段", audio: "段" };

/**
 * 生成节点卡片上的上游概览：「2 段文本 · 1 张图片」（数量在前、带量词，不会被读成节点名「文本 1」）；
 * 没有连入为空串（选择器返回基本值，只在变了时重渲染）。
 */
export function upstreamLabel(snapshot: CanvasSnapshot, nodeId: string): string {
  const counts = upstreamCountsOf(snapshot, nodeId);
  return ORDER.filter((media) => counts[media] > 0)
    .map((media) => `${counts[media]} ${UNIT[media]}${MEDIA_LABEL[media]}`)
    .join(" · ");
}

/** 生成节点里放素材引用的字段，按浮层里从上到下的顺序（图片参考、首帧、尾帧、参考图、参考视频、要编辑的视频、放不下的）。 */
const REF_ORDER = ["images", "first", "last", "refs", "ref_video", "edit_video", "overflow"] as const;

/** 能当上游文字的节点类型，与后端 evaluate._TEXT_SOURCES 同一组（按类型认，不看资源库节点当前的素材）。 */
const TEXT_SOURCE_TYPES: ReadonlySet<CanvasNode["type"]> = new Set(["text", "dropdown", "gen_text", "library"]);

/**
 * 上游文字，按拼接顺序（text_order）：只认终点仍是本节点、来源还在、来源是文字类节点的连线（与运行前检查 _text_edges
 * 同口径）。连进来却不在顺序里的文字连线不算（由「没接到位置的连线」单独列出）。浮层的上游文字、语音的「实际会朗读的
 * 内容」与 @ 候选共用。
 */
export function textOrderSources(
  snapshot: CanvasSnapshot,
  nodeId: string,
): Array<{ edgeId: string; sourceId: string; source: CanvasNode }> {
  const data = (snapshot.nodes[nodeId]?.data ?? {}) as unknown as Record<string, unknown>;
  const order: string[] = Array.isArray(data.text_order) ? data.text_order.map(String) : [];
  return order.flatMap((edgeId) => {
    const edge = snapshot.edges[edgeId];
    const source = edge?.target === nodeId ? snapshot.nodes[edge.source] : undefined;
    return edge && source && TEXT_SOURCE_TYPES.has(source.type) ? [{ edgeId, sourceId: edge.source, source }] : [];
  });
}

/**
 * 连进这个节点、却没放进任何位置的连线（与后端 evaluate._unbound_edges 同口径）：文字不在 text_order，
 * 图片 / 视频不在任何槽位也不在「放不下的素材」里；来源已不在、媒体本节点不收的不算。运行前检查把它们
 * 记在来源节点上（field = upstream），浮层的上游区按来源逐条列出、可断开后重新连接。按连线 id 排序。
 */
export function unboundEdgeIds(snapshot: CanvasSnapshot, nodeId: string): string[] {
  const node = snapshot.nodes[nodeId];
  if (!node) return [];
  const data = node.data as unknown as Record<string, unknown>;
  const bound = new Set<string>(Array.isArray(data.text_order) ? data.text_order.map(String) : []);
  for (const key of REF_ORDER) {
    const refs = data[key];
    for (const ref of Array.isArray(refs) ? refs : [refs]) {
      const edge = edgeOf(ref);
      if (edge) bound.add(edge);
    }
  }
  const accepted = ACCEPTS[node.type] ?? [];
  return Object.entries(snapshot.edges)
    .filter(([id, edge]) => {
      if (edge.target !== nodeId || bound.has(id)) return false;
      const media = outputMedia(snapshot.nodes[edge.source]);
      return media !== null && accepted.includes(media);
    })
    .map(([id]) => id)
    .sort();
}

/** 浮层里「没接到位置的连线」逐行显示的内容：来源节点名，同名的加序号区分（与 @ 候选同一口径）。 */
export function unboundEdgeRows(
  snapshot: CanvasSnapshot,
  nodeId: string,
): Array<{ edgeId: string; sourceId: string; label: string }> {
  const rows = unboundEdgeIds(snapshot, nodeId).map((edgeId) => {
    const sourceId = snapshot.edges[edgeId].source;
    return { edgeId, sourceId, name: snapshot.nodes[sourceId].name };
  });
  const labels = numberDuplicateNames(rows.map((row) => row.name));
  return rows.map(({ edgeId, sourceId }, index) => ({ edgeId, sourceId, label: labels[index] }));
}
