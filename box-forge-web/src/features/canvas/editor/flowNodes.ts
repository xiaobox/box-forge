import type { Edge, Node } from "@xyflow/react";
import type { Rect } from "../lib/initialViewport";
import { NODE_SPECS } from "../lib/nodeRegistry";
import type { CanvasEdge, CanvasNode, CanvasSnapshot } from "../types";

type CanvasFlowNodeData = { node: CanvasNode };
export type CanvasFlowNode = Node<CanvasFlowNodeData, "canvas">;

export const IN_HANDLE = "in";
export const OUT_HANDLE = "out";
/** 打开时定视角用的卡片估计高度（真实高度量过才知道；只影响第一次居中）。 */
const ESTIMATED_CARD_HEIGHT = 160;

/**
 * 读屏名称带上节点类型：卡片上的类型图标对读屏隐藏，节点改了名也要知道它是什么节点。
 * 英文界面名（Dropdown）与「节点」之间空一格。
 */
export function nodeAriaLabel(node: CanvasNode): string {
  const label = NODE_SPECS[node.type].label;
  return `${label}${/[A-Za-z]$/.test(label) ? " " : ""}节点：${node.name}`;
}

/**
 * 叠放次序：便签恒在最底层（贴在画布上的说明，不压住工作节点），其余按节点 id 稳定排。
 * 不能跟快照的键顺序——服务端按 JSONB 存，不保留插入顺序，重读一次就可能换一种叠法。选中的节点由 React Flow 抬到最上层。
 */
function stackOrder([idA, a]: [string, CanvasNode], [idB, b]: [string, CanvasNode]): number {
  const noteA = a.type === "note" ? 0 : 1;
  const noteB = b.type === "note" ? 0 : 1;
  if (noteA !== noteB) return noteA - noteB;
  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

/** 画布快照 → React Flow 元素。每个节点一张卡片（统一的 canvas 类型，卡片内部按节点类型渲染）。 */
export function toFlowElements(snapshot: CanvasSnapshot, editable: boolean): { nodes: CanvasFlowNode[]; edges: Edge[] } {
  const nodes: CanvasFlowNode[] = Object.entries(snapshot.nodes).sort(stackOrder).map(([id, node]) => ({
    id,
    type: "canvas",
    position: { x: node.x, y: node.y },
    data: { node },
    draggable: editable,
    connectable: editable && node.type !== "note",
    deletable: false,
    ariaLabel: nodeAriaLabel(node),
  }));
  const edges: Edge[] = Object.entries(snapshot.edges)
    .filter(([, edge]) => edge.source in snapshot.nodes && edge.target in snapshot.nodes)
    .map(([id, edge]) => flowEdge(id, edge, snapshot));
  return { nodes, edges };
}

interface CachedEdge {
  id: string;
  label: string;
  edge: Edge;
}

/**
 * 画布快照里没改到的连线对象原样复用（写入只复制被改的那条路径），按它记住上次生成的 React Flow 连线：
 * 连线与两端节点名都没变就沿用同一个对象，挪一个节点、选中一张卡片都不会让全部连线重渲染。
 */
const edgeCache = new WeakMap<CanvasEdge, CachedEdge>();

function flowEdge(id: string, edge: CanvasEdge, snapshot: CanvasSnapshot): Edge {
  // React Flow 默认读「Edge from <id> to <id>」：英文加内部编号
  const label = `「${snapshot.nodes[edge.source].name}」连到「${snapshot.nodes[edge.target].name}」`;
  const cached = edgeCache.get(edge);
  if (cached && cached.id === id && cached.label === label) return cached.edge;
  const next: Edge = {
    id,
    source: edge.source,
    target: edge.target,
    sourceHandle: OUT_HANDLE,
    targetHandle: IN_HANDLE,
    deletable: false,
    ariaLabel: label,
  };
  edgeCache.set(edge, { id, label, edge: next });
  return next;
}

/**
 * 快照换了：节点内容没变的沿用上一份对象（量过的尺寸、拖动中的位置都在里面，React Flow 也不重渲染它）；
 * 变了的换新对象、带上量过的尺寸——否则 React Flow 会把节点重新测量一遍，连线在量完之前画不出来。
 */
export function keepMeasured(next: CanvasFlowNode[], previous: CanvasFlowNode[]): CanvasFlowNode[] {
  const byId = new Map(previous.map((node) => [node.id, node]));
  return next.map((node) => {
    const old = byId.get(node.id);
    if (!old) return node;
    if (old.data.node === node.data.node && old.draggable === node.draggable) return old;
    return old.measured ? { ...node, measured: old.measured } : node;
  });
}

export interface MeasuredState {
  /** 这份节点是从哪一次 toFlowElements 来的。 */
  source: CanvasFlowNode[];
  nodes: CanvasFlowNode[];
}

export function nodesFor(state: MeasuredState, source: CanvasFlowNode[]): CanvasFlowNode[] {
  return state.source === source ? state.nodes : keepMeasured(source, state.nodes);
}

export function contentBounds(snapshot: CanvasSnapshot): Rect {
  const nodes = Object.values(snapshot.nodes);
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...nodes.map((n) => n.x));
  const top = Math.min(...nodes.map((n) => n.y));
  const right = Math.max(...nodes.map((n) => n.x + NODE_SPECS[n.type].width));
  const bottom = Math.max(...nodes.map((n) => n.y + ESTIMATED_CARD_HEIGHT));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
