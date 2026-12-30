import type { CanvasNode, CanvasOp, CanvasSnapshot, NodeDataMap, NodeType, Ref } from "../types";
import { outputMedia } from "./connectionRules";
import { clampName } from "./nodeNames";
import { edgeOf } from "./refs";

/** 生成节点 data 里放引用（上游连线或本机附件）的字段：列表型与单个型。 */
export const REF_LIST_KEYS = ["images", "refs", "overflow"] as const;
export const REF_SINGLE_KEYS = ["first", "last", "ref_video", "edit_video"] as const;

function isEdgeRef(ref: unknown, ids: ReadonlySet<string>): boolean {
  const edge = edgeOf(ref);
  return edge !== null && ids.has(edge);
}

export function addNodeOps(id: string, node: CanvasNode): CanvasOp[] {
  return [{ op: "add", path: ["nodes", id], value: node }];
}

/**
 * 连线：先加连线，再把引用放进目标节点（文本进 text_order；文本 / 图片生成的图片进 images；文本生成的视频进
 * ref_video；视频节点按模式放进首帧 / 尾帧 / 参考图 / 参考视频 / 编辑视频，第一部分 C5）。紧跟「加连线」按键写，每条单独看都合规。
 */
export function connectOps(snapshot: CanvasSnapshot, edgeId: string, sourceId: string, targetId: string): CanvasOp[] {
  const ops: CanvasOp[] = [{ op: "add", path: ["edges", edgeId], value: { source: sourceId, target: targetId } }];
  const target = snapshot.nodes[targetId];
  const media = outputMedia(snapshot.nodes[sourceId]);
  if (!target) return ops;
  if (media === "text" && "text_order" in target.data) {
    ops.push({ op: "set", path: ["nodes", targetId, "data", "text_order"], value: [...target.data.text_order, edgeId] });
  } else if (media === "image" && (target.type === "gen_text" || target.type === "gen_image")) {
    const images: Ref[] = [...target.data.images, { edge: edgeId }];
    ops.push({ op: "set", path: ["nodes", targetId, "data", "images"], value: images });
  } else if (media === "video" && target.type === "gen_text") {
    // 节点没有 ref_video 键时按键写会新建它；撤销是删掉这个键（canvasOps 的逆操作）
    if (!target.data.ref_video) ops.push({ op: "set", path: ["nodes", targetId, "data", "ref_video"], value: { edge: edgeId } });
  } else if (target.type === "gen_video") {
    const d = target.data;
    const bind = (key: "first" | "last" | "ref_video" | "edit_video") =>
      ops.push({ op: "set", path: ["nodes", targetId, "data", key], value: { edge: edgeId } });
    if (media === "image") {
      if ((d.mode === "first" || d.mode === "first_last") && d.first === null) bind("first");
      else if (d.mode === "first_last" && d.last === null) bind("last");
      else if (d.mode === "reference") {
        ops.push({ op: "set", path: ["nodes", targetId, "data", "refs"], value: [...d.refs, { edge: edgeId }] });
      }
    } else if (media === "video") {
      if (d.mode === "reference" && d.ref_video === null) bind("ref_video");
      else if (d.mode === "edit" && d.edit_video === null) bind("edit_video");
    }
  }
  return ops;
}

function unbindOps(nodeId: string, node: CanvasNode, removed: ReadonlySet<string>): CanvasOp[] {
  const data = node.data as unknown as Record<string, unknown>;
  const ops: CanvasOp[] = [];
  const order = data.text_order;
  if (Array.isArray(order) && order.some((id) => removed.has(id as string))) {
    ops.push({ op: "set", path: ["nodes", nodeId, "data", "text_order"], value: order.filter((id) => !removed.has(id as string)) });
  }
  for (const key of REF_LIST_KEYS) {
    const refs = data[key];
    if (Array.isArray(refs) && refs.some((ref) => isEdgeRef(ref, removed))) {
      ops.push({ op: "set", path: ["nodes", nodeId, "data", key], value: refs.filter((ref) => !isEdgeRef(ref, removed)) });
    }
  }
  for (const key of REF_SINGLE_KEYS) {
    if (isEdgeRef(data[key], removed)) ops.push({ op: "set", path: ["nodes", nodeId, "data", key], value: null });
  }
  return ops;
}

/**
 * 删除选中的节点与连线（spec §9.3：删节点同时删连线）。顺序：解绑引用 → 删连线 → 删节点，
 * 每一步都让服务端的单条 op 校验通过；撤销时逆操作倒序恰好是「加节点 → 加连线 → 恢复引用」。
 */
export function deleteElementsOps(
  snapshot: CanvasSnapshot,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
): CanvasOp[] {
  const doomedNodes = new Set(nodeIds.filter((id) => id in snapshot.nodes));
  const doomedEdges = new Set(edgeIds.filter((id) => id in snapshot.edges));
  for (const [id, edge] of Object.entries(snapshot.edges)) {
    if (doomedNodes.has(edge.source) || doomedNodes.has(edge.target)) doomedEdges.add(id);
  }
  const byTarget = new Map<string, Set<string>>();
  for (const id of doomedEdges) {
    const target = snapshot.edges[id].target;
    const set = byTarget.get(target) ?? new Set<string>();
    set.add(id);
    byTarget.set(target, set);
  }
  const ops: CanvasOp[] = [];
  for (const [targetId, removed] of byTarget) {
    const node = snapshot.nodes[targetId];
    if (node) ops.push(...unbindOps(targetId, node, removed));
  }
  for (const id of doomedEdges) ops.push({ op: "del", path: ["edges", id] });
  for (const id of doomedNodes) ops.push({ op: "del", path: ["nodes", id] });
  return ops;
}

export function moveNodesOps(
  snapshot: CanvasSnapshot,
  moves: ReadonlyArray<{ id: string; x: number; y: number }>,
): CanvasOp[] {
  const ops: CanvasOp[] = [];
  for (const move of moves) {
    const node = snapshot.nodes[move.id];
    if (!node) continue;
    const x = Math.round(move.x);
    const y = Math.round(move.y);
    if (x !== node.x) ops.push({ op: "set", path: ["nodes", move.id, "x"], value: x });
    if (y !== node.y) ops.push({ op: "set", path: ["nodes", move.id, "y"], value: y });
  }
  return ops;
}

/** 改名：去首尾空白、按码位截到 30 个字再发（后端只收无首尾空格、1–30 字的名称）。 */
export function renameNodeOps(id: string, name: string): CanvasOp[] {
  return [{ op: "set", path: ["nodes", id, "name"], value: clampName(name) }];
}

export function setDataOps<T extends NodeType>(id: string, data: NodeDataMap[T]): CanvasOp[] {
  return [{ op: "set", path: ["nodes", id, "data"], value: data }];
}
