import type { CanvasSnapshot, Media } from "../types";
import { outputMedia } from "./connectionRules";
import { isGenerateNode } from "./generateNodes";

export interface UpstreamIndex {
  /** 每个节点连进来的上游，按输出媒体计数。 */
  counts: ReadonlyMap<string, Readonly<Record<Media, number>>>;
  /** 每个节点连进来的生成节点（按连线出现顺序、去重）。 */
  generateSources: ReadonlyMap<string, readonly string[]>;
  /** 连向至少一个生成节点的来源节点（A-9）。 */
  feedsGenerate: ReadonlySet<string>;
}

const EMPTY: Readonly<Record<Media, number>> = Object.freeze({ text: 0, image: 0, video: 0, audio: 0 });
const cache = new WeakMap<CanvasSnapshot, UpstreamIndex>();

/**
 * 按快照缓存的上游索引（第 3 批 C26 / 第 2 批终审 B-5）：一份快照只扫一遍连线，200 张卡片在一次写入后查表即可，
 * 不再每张卡片各扫一遍全部连线。写入只换被改到的快照，挪动节点也会换快照——重建一次，结果不变。
 */
export function upstreamIndex(snapshot: CanvasSnapshot): UpstreamIndex {
  let index = cache.get(snapshot);
  if (index) return index;
  const counts = new Map<string, Record<Media, number>>();
  const generateSources = new Map<string, string[]>();
  const feeds = new Set<string>();
  for (const edge of Object.values(snapshot.edges)) {
    const source = snapshot.nodes[edge.source];
    const target = snapshot.nodes[edge.target];
    if (target && isGenerateNode(target)) feeds.add(edge.source);
    const media = outputMedia(source);
    if (media) {
      const current = counts.get(edge.target) ?? { ...EMPTY };
      current[media] += 1;
      counts.set(edge.target, current);
    }
    if (source && isGenerateNode(source)) {
      const list = generateSources.get(edge.target) ?? [];
      if (!list.includes(edge.source)) list.push(edge.source);
      generateSources.set(edge.target, list);
    }
  }
  index = { counts, generateSources, feedsGenerate: feeds };
  cache.set(snapshot, index);
  return index;
}

export function upstreamCountsOf(snapshot: CanvasSnapshot, nodeId: string): Readonly<Record<Media, number>> {
  return upstreamIndex(snapshot).counts.get(nodeId) ?? EMPTY;
}

/** 有没有生成节点连进来：运行全部里还没开始的节点，有生成上游才是「等待上游」（C24）。 */
export function hasGenerateUpstream(snapshot: CanvasSnapshot, nodeId: string): boolean {
  return (upstreamIndex(snapshot).generateSources.get(nodeId)?.length ?? 0) > 0;
}

/** 这个节点有没有连向生成节点（连出去的内容会被生成用到）。 */
export function feedsGenerate(snapshot: CanvasSnapshot, nodeId: string): boolean {
  return upstreamIndex(snapshot).feedsGenerate.has(nodeId);
}
