import { useQueryClient } from "@tanstack/react-query";
import { useStoreApi, type ReactFlowState } from "@xyflow/react";
import { useCallback } from "react";
import { readCachedCanvasModels } from "../hooks/useCanvasModels";
import { applyCanvasOps } from "../lib/canvasOps";
import { connectionProblem } from "../lib/connectionRules";
import { defaultModelData } from "../lib/defaultModel";
import { TOOLBAR_CLEARANCE } from "../lib/initialViewport";
import { newElementId } from "../lib/ids";
import { nameForNewNode } from "../lib/nodeNames";
import { createNode, estimatedCardHeight, NODE_SPECS } from "../lib/nodeRegistry";
import { addNodeOps, connectOps } from "../lib/opBuilders";
import { rejectionMessage } from "../lib/rejectionMessages";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { CanvasNode, CanvasOp, CanvasSnapshot, NodeDataMap, NodeType } from "../types";
import { useCanvasEditor, useCanvasUiStore } from "./CanvasEditorContext";

/** 卡片之间至少留的空（画布坐标），也是找空位时每一步多挪的距离。 */
const GAP = 32;
/** 找空位时往外扩几圈；都占满时放回起点（与以前一样，只是叠着）。 */
const MAX_RINGS = 3;
/** 「在视口里」要离画布区边缘多远（屏幕像素）；左边另外让出悬浮工具栏。 */
const VIEW_INSET = 16;
const HEADER_OFFSET = 60;
const WIDEST_CARD = Math.max(...Object.values(NODE_SPECS).map((spec) => spec.width));
/** 不带素材预览的卡片里最高的那种（文本、生成节点）。 */
const COMMON_CARD_HEIGHT = Math.max(estimatedCardHeight("text"), estimatedCardHeight("gen_text"));

type Rect = { x: number; y: number; w: number; h: number };

/** 卡片占的矩形：量到了用实际尺寸，没量到（刚建、还没渲染）按卡片宽度与估计高度算。 */
function rectOf(flow: ReactFlowState, id: string, node: CanvasNode): Rect {
  const measured = flow.nodeLookup.get(id)?.measured;
  return {
    x: node.x,
    y: node.y,
    w: measured?.width ?? NODE_SPECS[node.type].width,
    h: measured?.height ?? estimatedCardHeight(node.type),
  };
}

function crowded(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
}

/** 整张卡片都落在当前视口里（画布区还没量到尺寸时一律算不在）。 */
function inView(flow: ReactFlowState, rect: Rect): boolean {
  const [tx, ty, zoom] = flow.transform;
  const left = (TOOLBAR_CLEARANCE + VIEW_INSET - tx) / zoom;
  const top = (VIEW_INSET - ty) / zoom;
  const right = (flow.width - VIEW_INSET - tx) / zoom;
  const bottom = (flow.height - VIEW_INSET - ty) / zoom;
  return rect.x >= left && rect.y >= top && rect.x + rect.w <= right && rect.y + rect.h <= bottom;
}

/** 第 ring 圈的格点（相对起点的步数）：先正右、正下、正左、正上，再按离得近、顺时针的顺序放斜角。 */
function ringSteps(ring: number): Array<[number, number]> {
  const steps: Array<[number, number]> = [];
  for (let i = -ring; i <= ring; i += 1) {
    for (let j = -ring; j <= ring; j += 1) if (Math.max(Math.abs(i), Math.abs(j)) === ring) steps.push([i, j]);
  }
  const clockwise = ([i, j]: [number, number]) => (Math.atan2(j, i) + 2 * Math.PI) % (2 * Math.PI);
  return steps.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])) || clockwise(a) - clockwise(b));
}

/**
 * 从 start 开始找一块不与别的卡片相交（并留出间距）的地方：先看起点，再一圈圈往外按右、下、左、上试，优先放在
 * 视口里看得见的位置（同原型的找空位规则），连着新建几个节点时不叠在一起。
 */
function freeSpot(
  snapshot: CanvasSnapshot,
  flow: ReactFlowState,
  type: NodeType,
  start: { x: number; y: number },
): { x: number; y: number } {
  const origin = { x: Math.round(start.x), y: Math.round(start.y) };
  const w = NODE_SPECS[type].width;
  const h = estimatedCardHeight(type);
  const taken = Object.entries(snapshot.nodes).map(([id, node]) => rectOf(flow, id, node));
  // 每一步至少挪过一张常见的卡片（最宽的卡片、不带预览的卡片里最高的），旁边是别的类型时也能一步让开
  const stepX = Math.max(w, WIDEST_CARD) + GAP;
  const stepY = Math.max(h, COMMON_CARD_HEIGHT) + GAP;
  const candidates = [origin];
  for (let ring = 1; ring <= MAX_RINGS; ring += 1) {
    for (const [i, j] of ringSteps(ring)) candidates.push({ x: origin.x + i * stepX, y: origin.y + j * stepY });
  }
  const free = candidates.filter((spot) => !taken.some((rect) => crowded({ ...spot, w, h }, rect)));
  return free.find((spot) => inView(flow, { ...spot, w, h })) ?? free[0] ?? origin;
}

/** 视口中央放一张这类卡片时卡片左上角的画布坐标。 */
function viewportCenter(
  flow: { width: number; height: number; transform: [number, number, number] },
  type: NodeType,
): { x: number; y: number } {
  const [tx, ty, zoom] = flow.transform;
  return {
    x: (flow.width / 2 - tx) / zoom - NODE_SPECS[type].width / 2,
    y: (flow.height / 2 - ty) / zoom - HEADER_OFFSET,
  };
}

export interface AddNodeOptions {
  /** 卡片左上角的画布坐标；不给就放在视口中央。 */
  at?: { x: number; y: number };
  name?: string;
  data?: Partial<NodeDataMap[NodeType]>;
  /** 默认 true：新建后选中它并打开浮层（新建即编辑）。 */
  select?: boolean;
  /** 从这个节点连到新节点：新建与连线一次写入，撤销一步回到原样。连不上（规则不允许）时只新建。 */
  connectFrom?: string;
}

/**
 * 新建一个节点：一次写入「添加 X」（带 connectFrom 时「添加X并连线」），可撤销；到上限时在画布上说明原因、不写入。
 * 生成节点带上默认模型（D3），按连线之后的样子选（从图片拖出的文本节点只选能看图的），与添加节点同一次写入；
 * 模型目录还没取到时照旧新建、不补写。
 */
export function useNodeCreation(): (type: NodeType, options?: AddNodeOptions) => string | null {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const flowStore = useStoreApi();
  const queryClient = useQueryClient();
  const { maxNodes } = useCanvasEditor();
  return useCallback(
    (type, options = {}) => {
      const state = store.getState();
      if (Object.keys(state.snapshot.nodes).length >= maxNodes) {
        ui.getState().showHint(rejectionMessage("too_many_nodes"));
        return null;
      }
      // 文档只存整数坐标：落点多由屏幕坐标换算来，带小数
      const flow = flowStore.getState();
      const position = options.at
        ? { x: Math.round(options.at.x), y: Math.round(options.at.y) }
        : freeSpot(state.snapshot, flow, type, viewportCenter(flow, type));
      const name = options.name ?? nameForNewNode(state.snapshot, type);
      const id = newElementId();
      const data = options.data ?? {};
      const bare = createNode(type, position, name, data);
      const withNode = (node: CanvasNode): CanvasSnapshot => ({ ...state.snapshot, nodes: { ...state.snapshot.nodes, [id]: node } });
      const from = options.connectFrom;
      const connects = from !== undefined && connectionProblem(withNode(bare), from, id) === null;
      const edgeId = newElementId();
      // 默认模型按连上之后的数据选：模型字段与连线写的字段不重叠，先放模型再连线
      const connected = connects ? applyCanvasOps(withNode(bare), connectOps(withNode(bare), edgeId, from, id)).snapshot.nodes[id] : bare;
      const { catalog, models } = readCachedCanvasModels(queryClient);
      const node = createNode(type, position, name, { ...defaultModelData(type, connected.data, catalog, models), ...data });
      const ops: CanvasOp[] = addNodeOps(id, node);
      let label = `添加${NODE_SPECS[type].label}`;
      if (connects) {
        ops.push(...connectOps(withNode(node), edgeId, from, id));
        label = `添加${NODE_SPECS[type].label}并连线`;
      }
      if (!state.commit(ops, { label })) return null;
      if (options.select !== false) ui.getState().selectAndOpen(id);
      return id;
    },
    [flowStore, maxNodes, queryClient, store, ui],
  );
}

export interface AddNodesOptions {
  /** 第一张卡片左上角的画布坐标；不给就从视口中央开始。 */
  at?: { x: number; y: number };
  /** 每张卡片相对第一张的位置（画布坐标）。 */
  offsets: ReadonlyArray<{ x: number; y: number }>;
  label: string;
}

/**
 * 一次新建同类的多个节点（拖入多个文件）：一次写入、一步撤销；最后一个被选中并打开浮层。
 * 超过节点上限的部分不建，并在画布上说明原因；返回新建的 id（按 items 顺序，没建的不在里面）。
 */
export function useNodesCreation(): (
  type: NodeType,
  items: ReadonlyArray<Partial<NodeDataMap[NodeType]>>,
  options: AddNodesOptions,
) => string[] {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const flowStore = useStoreApi();
  const { maxNodes } = useCanvasEditor();
  return useCallback(
    (type, items, options) => {
      const state = store.getState();
      const room = Math.max(0, maxNodes - Object.keys(state.snapshot.nodes).length);
      if (items.length > room) ui.getState().showHint(rejectionMessage("too_many_nodes"));
      const kept = items.slice(0, room);
      if (kept.length === 0) return [];
      // 文档只存整数坐标（与单个新建同一口径）：先把起点取整，各张卡片的相对位置保持不变
      const flow = flowStore.getState();
      const origin = options.at
        ? { x: Math.round(options.at.x), y: Math.round(options.at.y) }
        : freeSpot(state.snapshot, flow, type, viewportCenter(flow, type));
      let snapshot = state.snapshot;
      const ops: CanvasOp[] = [];
      const ids = kept.map((data, index) => {
        const id = newElementId();
        const offset = options.offsets[index] ?? { x: 0, y: 0 };
        const node = createNode(type, { x: origin.x + offset.x, y: origin.y + offset.y }, nameForNewNode(snapshot, type), data);
        snapshot = { ...snapshot, nodes: { ...snapshot.nodes, [id]: node } };
        ops.push(...addNodeOps(id, node));
        return id;
      });
      if (!state.commit(ops, { label: options.label })) return [];
      ui.getState().selectAndOpen(ids[ids.length - 1]);
      return ids;
    },
    [flowStore, maxNodes, store, ui],
  );
}
