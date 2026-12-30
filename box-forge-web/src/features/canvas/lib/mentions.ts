import type { CanvasNode, CanvasSnapshot, Ref } from "../types";
import { numberDuplicateNames } from "./nodeNames";
import { refTarget, type LabelOf, type MentionTarget, type MentionView } from "./promptTokens";
import { textOrderSources } from "./upstream";

export type MentionCandidate =
  | { kind: "text"; target: MentionTarget; label: string; sourceId: string; source: CanvasNode }
  | { kind: "image"; target: MentionTarget; label: string; ref: Ref; sourceId: string | null; source: CanvasNode | null };

const INVALID: MentionView = { label: "已失效", invalid: true };

type PromptNode = Extract<CanvasNode, { type: "gen_text" | "gen_image" | "gen_video" }>;

/** 有提示词、能用 @ 引用的节点；语音节点的朗读正文不支持引用（第一部分 C6）。 */
function isPromptNode(node: CanvasNode | undefined): node is PromptNode {
  return node?.type === "gen_text" || node?.type === "gen_image" || node?.type === "gen_video";
}

/** 本节点当前会发送的图片与它们在提示词里的称呼（第一部分 C6）；放不下的素材不算。 */
function imageSlots(node: PromptNode): Array<{ ref: Ref; label: string }> {
  if (node.type !== "gen_video") return node.data.images.map((ref, i) => ({ ref, label: `图${i + 1}` }));
  const { first, last, refs } = node.data;
  return [
    ...(first ? [{ ref: first, label: "首帧" }] : []),
    ...(last ? [{ ref: last, label: "尾帧" }] : []),
    ...refs.map((ref, i) => ({ ref, label: `图${i + 1}` })),
  ];
}

function targetKey(target: MentionTarget): string {
  return `${target.kind}:${target.id}`;
}

/**
 * 可引用的上游：上游文字（按拼接顺序，同名加序号）在前，图片在后。同一素材放在多个位置（首帧与尾帧同图、
 * images 里重复）只列第一次出现的那个称呼，与后端 prompting.py 的替换口径一致。
 */
export function mentionCandidates(snapshot: CanvasSnapshot, nodeId: string): MentionCandidate[] {
  const node = snapshot.nodes[nodeId];
  if (!isPromptNode(node)) return [];
  // 上游文字与后端 evaluate._text_edges 同口径：没排进 text_order 的不算（后端另报问题）；资源库节点换成了非文字素材
  // 却还在顺序里时仍算（后端不报引用失效，另报内容不可用）
  const upstream = textOrderSources(snapshot, nodeId);
  const labels = numberDuplicateNames(upstream.map(({ source }) => source.name));
  const texts: MentionCandidate[] = upstream.map(({ sourceId, source }, index) => ({
    kind: "text",
    target: { kind: "node", id: sourceId },
    label: labels[index],
    sourceId,
    source,
  }));
  const seen = new Set<string>();
  const images: MentionCandidate[] = imageSlots(node).flatMap(({ ref, label }) => {
    const target = refTarget(ref);
    if (seen.has(targetKey(target))) return [];
    seen.add(targetKey(target));
    const sourceId = "edge" in ref ? (snapshot.edges[ref.edge]?.source ?? null) : null;
    const source = sourceId ? (snapshot.nodes[sourceId] ?? null) : null;
    return [{ kind: "image", target, label, ref, sourceId, source }];
  });
  return [...texts, ...images];
}

const labelCache = new WeakMap<CanvasSnapshot, Map<string, LabelOf>>();

/** 本节点当前上游的称呼（同一份快照里同一节点只算一次：200 张卡片在一次写入后不重复扫候选，C26）。 */
export function mentionLabelOf(snapshot: CanvasSnapshot, nodeId: string): LabelOf {
  let byNode = labelCache.get(snapshot);
  if (!byNode) {
    byNode = new Map();
    labelCache.set(snapshot, byNode);
  }
  let labelOf = byNode.get(nodeId);
  if (!labelOf) {
    labelOf = computeLabelOf(snapshot, nodeId);
    byNode.set(nodeId, labelOf);
  }
  return labelOf;
}

/** 引用在编辑器里显示的标签：不在候选里的一律「已失效」（运行前检查报 ref_invalid）。 */
function computeLabelOf(snapshot: CanvasSnapshot, nodeId: string): LabelOf {
  const labels = new Map<string, string>();
  for (const c of mentionCandidates(snapshot, nodeId)) {
    if (!labels.has(targetKey(c.target))) labels.set(targetKey(c.target), c.label);
  }
  return (target) => {
    const label = labels.get(targetKey(target));
    return label === undefined ? INVALID : { label, invalid: false };
  };
}
