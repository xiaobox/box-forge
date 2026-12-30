import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  SelectionMode,
  useNodesInitialized,
  useReactFlow,
  useStore,
  useStoreApi,
  type EdgeChange,
  type FinalConnectionState,
  type NodeChange,
  type NodeTypes,
  type ReactFlowInstance,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./canvas.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { cx } from "../../../shared/components/forge/utils";
import {
  fitViewPadding,
  initialViewport,
  MINIMAP_CLEARANCE,
  MINIMAP_SIZE,
  TOOLBAR_CLEARANCE,
  viewportInsets,
} from "../lib/initialViewport";
import { NODE_SPECS } from "../lib/nodeRegistry";
import { moveNodesOps } from "../lib/opBuilders";
import { readViewport, writeViewport } from "../lib/viewportStorage";
import { CanvasNodeCard } from "../nodes/CanvasNodeCard";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasSnapshot, NodeType } from "../types";
import { EDITABLE_ARIA_LABELS, READONLY_ARIA_LABELS } from "./ariaLabels";
import { useCanvasEditor, useCanvasUi, useCanvasUiStore } from "./CanvasEditorContext";
import { TOOLBAR_DRAG_TYPE } from "./CanvasToolbar";
import { contentBounds, nodesFor, toFlowElements, type CanvasFlowNode, type MeasuredState } from "./flowNodes";
import { GestureHint } from "./GestureHint";
import { useConnectionHandlers } from "./useConnectionHandlers";

const NODE_TYPES: NodeTypes = { canvas: CanvasNodeCard };

/**
 * 按下后挪过这么多屏幕像素才算拖动；没超过还算一次点击（与 growth 同值）。拖动门槛（nodeDragThreshold）与点击距离
 * （nodeClickDistance）必须同值：一旦算拖动，d3-drag 就吞掉松手后浏览器补发的那次 click，onNodeClick 不会把浮层打开；
 * 点击距离若比门槛大，挪过门槛又没过点击距离时会先被拖动选中、再被那次 click 打开浮层。
 */
const NODE_DRAG_THRESHOLD = 4;
/** 拖线时离输入端这么近（屏幕像素）就吸上去；比默认 20 宽一点，12px 的端口不用对得很准。 */
const CONNECTION_RADIUS = 28;
/** 拖动平移只认鼠标中键（左键拖空白处是框选）；按住空格时左键也平移（panActivationKeyCode）。 */
const PAN_BUTTONS = [1];
const DROP_HEADER_OFFSET = 18;
const PRO_OPTIONS = { hideAttribution: true };
/** 应用模版后适应视角的过渡时长（与弹层开合同一档）。 */
const FIT_DURATION_MS = 200;

function minimapNodeClass(node: CanvasFlowNode): string {
  return NODE_SPECS[node.data.node.type].group === "generate" ? "canvas-minimap-generate" : "";
}

interface Props {
  /** 从工具栏拖到画布上：交给编辑页决定怎么建（上传 / 资源库先选素材）。at 是卡片左上角的画布坐标。 */
  onDropNode: (type: NodeType, at: { x: number; y: number }) => void;
  /** 把本机文件拖到画布上：每个文件一个上传节点。at 是第一张卡片左上角的画布坐标；不给就不收文件。 */
  onDropFiles?: (files: File[], at: { x: number; y: number }) => void;
  /** 在画布上层挂的东西。 */
  children?: ReactNode;
  /** 记住视角（按画布存在浏览器本地，spec K-9）；模版预览这类临时画布不记（第 4 批 C49）。默认记。 */
  persistViewport?: boolean;
  /**
   * 首屏视角按量好的卡片尺寸定（模版预览用，2026-10-06 终审）：画布先按估计高度摆好、保持透明，卡片全部量好后
   * 按真实范围再定一次视角才显示——示例图按已知尺寸撑高的卡片不会被切在画布区外，显示后也不跳。
   * 默认 false：编辑页仍按估计高度立即定视角（时机不变）。
   */
  fitToMeasured?: boolean;
}

/** 按量好的尺寸定视角时最多等这么久；还没量好就先按估计的视角显示，不让画布一直透明。 */
const MEASURED_FIT_TIMEOUT_MS = 1000;

/** 焦点无处可落：在页面上、元素已卸下，或还留在正在收起的弹窗里（收起后就掉到页面上）。 */
function focusLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected || !!active.closest('[role="dialog"][data-state="closed"]');
}

/** 最靠上、同一高度再最靠左的节点：流程通常从这里读起。 */
function topLeftNodeId(snapshot: CanvasSnapshot): string | null {
  let best: [string, number, number] | null = null;
  for (const [id, node] of Object.entries(snapshot.nodes)) {
    if (!best || node.y < best[2] || (node.y === best[2] && node.x < best[1])) best = [id, node.x, node.y];
  }
  return best?.[0] ?? null;
}

/** React Flow 的键盘处理遇到带这个类的元素就当输入框，不做选中 / 移动。 */
const NO_KEY_CLASS = "nokey";

/** 按键落在卡片本身上（Tab 聚焦到的节点），不是卡片里的控件。 */
function isCard(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && target.classList.contains("react-flow__node");
}

/** 点在卡片里的控件上（下拉、播放键这些 nodrag 区域）：是在用控件，不算「点了这张卡片」。 */
function onCardControl(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest(".nodrag");
}

export function FlowCanvas({ onDropNode, onDropFiles, children, persistViewport = true, fitToMeasured = false }: Props) {
  const { canvasId, readonly } = useCanvasEditor();
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const snapshot = useCanvasDocument((s) => s.snapshot);
  const selectedNodeIds = useCanvasUi((s) => s.selectedNodeIds);
  const selectedEdgeIds = useCanvasUi((s) => s.selectedEdgeIds);
  // 完整预览开着时空格归弹层（播放 / 暂停）：React Flow 的平移键会在 document 上把空格的默认动作拦掉
  const previewOpen = useCanvasUi((s) => s.assetPreview !== null);
  const editable = !readonly;
  // 可编辑时左侧有悬浮工具栏、有节点时右下角有缩略图：定视角与「看全图」都把它们让出来
  const leftInset = editable ? TOOLBAR_CLEARANCE : 0;
  const flow = useMemo(() => toFlowElements(snapshot, editable), [snapshot, editable]);
  const hasMinimap = flow.nodes.length > 0;
  const paneWidth = useStore((s) => s.width);
  const paneHeight = useStore((s) => s.height);
  const bounds = useMemo(() => contentBounds(snapshot), [snapshot]);
  const fitViewOptions = useMemo(
    () => ({
      padding: fitViewPadding(
        viewportInsets(bounds, { width: paneWidth, height: paneHeight }, leftInset, hasMinimap ? MINIMAP_CLEARANCE : null),
      ),
      maxZoom: 1,
    }),
    [bounds, paneWidth, paneHeight, leftInset, hasMinimap],
  );

  const [measured, setMeasured] = useState<MeasuredState>({ source: flow.nodes, nodes: flow.nodes });
  const baseNodes = useMemo(() => nodesFor(measured, flow.nodes), [measured, flow.nodes]);
  const nodes = useMemo(
    () =>
      baseNodes.map((node) => {
        const selected = selectedNodeIds.has(node.id);
        return !!node.selected === selected ? node : { ...node, selected };
      }),
    [baseNodes, selectedNodeIds],
  );
  const edges = useMemo(
    () => flow.edges.map((edge) => (selectedEdgeIds.has(edge.id) ? { ...edge, selected: true } : edge)),
    [flow.edges, selectedEdgeIds],
  );

  // 聚焦卡片上按下的空格：React Flow 把它当「选中这一张」，可空格是平移键——按住空格挪画布会把多选换成这一张。
  // 捕获阶段给按键目标临时挂上 React Flow 认的 nokey（它的键盘选中见到 nokey 就不动），冒泡回到画布根时摘掉。
  // 摘在事件到 window 之前，React Flow 挂在 window 上的平移键照常生效；回车、方向键不受影响。
  // 不能在捕获阶段直接拦停：那样空格到不了 window，平移键就不灵了；也不能不收它报来的选中——它已经改了自己的内部状态
  const spaceGuarded = useRef<HTMLElement | null>(null);
  const releaseSpaceGuard = useCallback(() => {
    spaceGuarded.current?.classList.remove(NO_KEY_CLASS);
    spaceGuarded.current = null;
  }, []);
  const onKeyDownCapture = useCallback(
    (event: ReactKeyboardEvent) => {
      releaseSpaceGuard();
      const target = event.target;
      if (event.key !== " " || !isCard(target) || target.classList.contains(NO_KEY_CLASS)) return;
      target.classList.add(NO_KEY_CLASS);
      spaceGuarded.current = target;
      // 冒泡没回到画布根（有人中途拦停）时兜底摘掉
      window.setTimeout(releaseSpaceGuard, 0);
    },
    [releaseSpaceGuard],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange<CanvasFlowNode>[]) => {
      const selects = changes.flatMap((c) => (c.type === "select" ? [{ id: c.id, selected: c.selected }] : []));
      if (selects.length > 0) ui.getState().applySelectChanges("node", selects);
      const rest = changes.filter((c) => c.type === "dimensions" || c.type === "position");
      if (rest.length === 0) return;
      if (editable) {
        // 拖完放下、方向键挪一下：都是 dragging=false 的位置变化，这时才写回画布（多选拖动是一次写入）
        const drops = rest.flatMap((c) =>
          c.type === "position" && c.dragging === false && c.position ? [{ id: c.id, ...c.position }] : [],
        );
        if (drops.length > 0) {
          const ops = moveNodesOps(store.getState().snapshot, drops);
          if (ops.length > 0) store.getState().commit(ops, { label: "移动" });
        }
      }
      setMeasured((prev) => ({ source: flow.nodes, nodes: applyNodeChanges(rest, nodesFor(prev, flow.nodes)) }));
    },
    [editable, flow.nodes, store, ui],
  );

  // 框选只选节点：React Flow 默认把框里节点的连线（连到框外节点的也算）一起选中，满屏高亮线很吵，
  // 取消某张卡片后它的连线还留在选中里，再按 Delete 会断掉没想断的线。删节点本来就连带删线，线单独点选。
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const boxSelecting = ui.getState().boxSelecting;
      const selects = changes.flatMap((c) =>
        c.type === "select" && !(boxSelecting && c.selected) ? [{ id: c.id, selected: c.selected }] : [],
      );
      if (selects.length > 0) ui.getState().applySelectChanges("edge", selects);
    },
    [ui],
  );
  const onSelectionStart = useCallback(() => ui.getState().setBoxSelecting(true), [ui]);
  // 框选的结束不只靠 onSelectionEnd：指针被取消（系统手势、切走窗口）或松手没收到时它不会来，
  // 下一次按下、点画布空白处都先复位，免得之后点选连线被当成框选拦下
  const endBoxSelection = useCallback(() => ui.getState().setBoxSelecting(false), [ui]);

  const onMoveEnd = useCallback(
    (_event: MouseEvent | TouchEvent | null, viewport: Viewport) => {
      if (persistViewport) writeViewport(canvasId, viewport);
    },
    [canvasId, persistViewport],
  );

  // 打开时的视角：本地记过就用；没有就等 React Flow 量好画布大小后按「可读优先」定一次，定好前先透明
  const flowStore = useStoreApi();
  const [storedViewport] = useState(() => (persistViewport ? readViewport(canvasId) : null));
  const [ready, setReady] = useState(storedViewport !== null);
  // 按量好的尺寸定视角：onInit 先按估计摆好（透明），等卡片量好再定（见下）
  const waitMeasured = fitToMeasured && storedViewport === null;
  const [inited, setInited] = useState(false);
  const reveal = useCallback(() => {
    setReady(true);
    ui.getState().setViewportReady(true);
  }, [ui]);
  const onInit = useCallback(
    (instance: ReactFlowInstance<CanvasFlowNode>) => {
      if (!storedViewport) {
        const { width, height } = flowStore.getState();
        const current = store.getState().snapshot;
        const corner = Object.keys(current.nodes).length > 0 ? MINIMAP_CLEARANCE : null;
        void instance.setViewport(initialViewport(contentBounds(current), { width, height }, leftInset, corner));
      }
      // 空画布没什么可量的：直接显示
      if (waitMeasured && Object.keys(store.getState().snapshot.nodes).length > 0) setInited(true);
      else reveal();
    },
    [flowStore, store, storedViewport, leftInset, waitMeasured, reveal],
  );

  const { screenToFlowPosition, fitView, getViewport, getNodesBounds, setViewport } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  useEffect(() => {
    if (!waitMeasured || !inited || ready) return;
    if (!nodesInitialized || flow.nodes.length === 0) {
      const timer = window.setTimeout(reveal, MEASURED_FIT_TIMEOUT_MS);
      return () => window.clearTimeout(timer);
    }
    const { width, height } = flowStore.getState();
    const measured = getNodesBounds(flow.nodes.map((n) => n.id));
    void setViewport(initialViewport(measured, { width, height }, leftInset, MINIMAP_CLEARANCE)).then(reveal);
  }, [waitMeasured, inited, ready, nodesInitialized, flow.nodes, flowStore, getNodesBounds, setViewport, leftInset, reveal]);

  // 应用模版后（发起页签请求一次）视角适应到全部节点，与「看全图」同一口径（让出工具栏与缩略图）。要等节点量好尺寸，
  // 否则新节点尺寸为 0、算出的范围偏小；内容晚到（回声后到、跳号整份重读）按序号等到它进来——只看「有没有节点」的话，
  // 重读放弃后用户自己加的第一个节点也会触发。程序适应会不会触发 onMoveEnd 不赌，
  // 完成后显式记下视角。焦点这时若已无处可落（弹窗关掉后掉到页面上），交给最靠左上的节点：键盘用户接着就在画布里
  const fitRequest = useCanvasUi((s) => s.fitRequest);
  const fitSeq = useCanvasUi((s) => s.fitSeq);
  const docSeq = useCanvasDocument((s) => s.seq);
  const handledFit = useRef(fitRequest);
  useEffect(() => {
    if (fitRequest === handledFit.current || docSeq < fitSeq || !nodesInitialized || flow.nodes.length === 0) return;
    handledFit.current = fitRequest;
    void fitView({ ...fitViewOptions, duration: FIT_DURATION_MS }).then(() => {
      if (persistViewport) writeViewport(canvasId, getViewport());
      if (!focusLost()) return;
      const first = topLeftNodeId(store.getState().snapshot);
      if (first) flowStore.getState().domNode?.querySelector<HTMLElement>(`.react-flow__node[data-id="${first}"]`)?.focus();
    });
  }, [fitRequest, fitSeq, docSeq, nodesInitialized, flow.nodes.length, fitView, fitViewOptions, getViewport, persistViewport, canvasId, store, flowStore]);
  const connection = useConnectionHandlers();
  const { onConnectEnd: handleConnectEnd } = connection;
  // 拖线松手之后，浏览器还会在按下点与松手点的共同祖先上补一次 click：拖回自己（松在起点卡片或它的端口上）时，
  // 这个祖先就是起点卡片，不拦会选中它并弹出浮层（spec §9.3：拖回自己什么也不做）。松手时记一笔，
  // 这次 click 在画布根上捕获阶段吞掉；没有 click 跟来（在窗口外松手）就在下一个宏任务里作废。
  const connectionJustEnded = useRef(false);
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      connectionJustEnded.current = true;
      window.setTimeout(() => {
        connectionJustEnded.current = false;
      }, 0);
      handleConnectEnd(event, state);
    },
    [handleConnectEnd],
  );
  const onClickCapture = useCallback((event: ReactMouseEvent) => {
    if (!connectionJustEnded.current) return;
    connectionJustEnded.current = false;
    event.stopPropagation();
  }, []);
  const onDragOver = (event: DragEvent) => {
    const types = event.dataTransfer.types;
    if (!editable || !(types.includes(TOOLBAR_DRAG_TYPE) || (onDropFiles && types.includes("Files")))) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const onDrop = (event: DragEvent) => {
    if (!editable) return;
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const files = [...event.dataTransfer.files];
    if (files.length > 0 && onDropFiles) {
      event.preventDefault();
      onDropFiles(files, { x: point.x - NODE_SPECS.upload.width / 2, y: point.y - DROP_HEADER_OFFSET });
      return;
    }
    const type = event.dataTransfer.getData(TOOLBAR_DRAG_TYPE) as NodeType;
    if (!(type in NODE_SPECS)) return;
    event.preventDefault();
    onDropNode(type, { x: point.x - NODE_SPECS[type].width / 2, y: point.y - DROP_HEADER_OFFSET });
  };
  // 点一下卡片本身打开浮层（2026-10-05 修订：拖动、框选只改变选中，不弹）；点在卡片里的控件上是在用控件，不弹。
  // 拖过门槛后 d3-drag 会吞掉松手后的那次点击，所以拖动不会走到这里
  const onNodeClick = useCallback(
    (event: ReactMouseEvent, node: CanvasFlowNode) => {
      if (!onCardControl(event.target)) ui.getState().openInspector(node.id);
    },
    [ui],
  );
  // 键盘：Tab 到卡片上按回车与点一下同等；按键落在卡片里的控件上不算。空格不算：空格是平移键，
  // 拖完节点焦点还留在卡片上，按住空格挪画布时不能弹出浮层（空格对卡片的选中也已在捕获阶段拦下，见上）。
  // 冒泡回到画布根时摘掉空格的临时标记
  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent) => {
      releaseSpaceGuard();
      const card = event.target;
      if (event.key === "Enter" && isCard(card) && card.dataset.id) ui.getState().openInspector(card.dataset.id, { focus: true });
    },
    [releaseSpaceGuard, ui],
  );

  return (
    <ReactFlow<CanvasFlowNode>
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={onNodeClick}
      onSelectionStart={onSelectionStart}
      onSelectionEnd={endBoxSelection}
      onPaneClick={endBoxSelection}
      onPointerDownCapture={endBoxSelection}
      onPointerCancel={endBoxSelection}
      onInit={onInit}
      onMoveEnd={onMoveEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isValidConnection={connection.isValidConnection}
      onConnect={connection.onConnect}
      onConnectStart={connection.onConnectStart}
      onConnectEnd={onConnectEnd}
      onClickCapture={onClickCapture}
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={onKeyDown}
      connectionRadius={CONNECTION_RADIUS}
      // 只支持拖线：React Flow 默认的「点一下输出端、再点输入端」没有任何提示，接上 onConnect 后会成为看不见的连线入口
      connectOnClick={false}
      defaultViewport={storedViewport ?? { x: 0, y: 0, zoom: 1 }}
      minZoom={0.1}
      maxZoom={2}
      panOnScroll
      zoomActivationKeyCode={["Meta", "Control"]}
      // 手势（2026-10-05 用户选定，与 Figma 一致）：左键拖空白处框选，框到卡片的一部分就算选中；
      // 平移靠触控板双指滑动、按住空格拖动、鼠标中键拖动。Shift 拖动照旧能框选（从卡片上起框也行）
      selectionOnDrag
      selectionMode={SelectionMode.Partial}
      panOnDrag={PAN_BUTTONS}
      panActivationKeyCode={previewOpen ? null : "Space"}
      selectionKeyCode="Shift"
      multiSelectionKeyCode={["Meta", "Control"]}
      deleteKeyCode={null}
      zoomOnDoubleClick={false}
      nodesDraggable={editable}
      nodesConnectable={editable}
      nodeDragThreshold={NODE_DRAG_THRESHOLD}
      nodeClickDistance={NODE_DRAG_THRESHOLD}
      onlyRenderVisibleElements
      // 选中的节点抬到最上层（叠放次序见 flowNodes.toFlowElements）
      elevateNodesOnSelect
      // 隐藏 React Flow 署名（MIT 许可允许；用户 2026-10-05 要求隐藏）
      proOptions={PRO_OPTIONS}
      ariaLabelConfig={editable ? EDITABLE_ARIA_LABELS : READONLY_ARIA_LABELS}
      className={cx(
        "canvas-flow transition-opacity duration-short",
        editable && "canvas-flow--editable",
        ready ? "opacity-100" : "opacity-0",
      )}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
      <Controls
        showInteractive={false}
        fitViewOptions={fitViewOptions}
        position="bottom-left"
        className="overflow-hidden rounded-md border border-border"
      />
      {/* 空白画布不放缩略图：一块空白方框只是噪音 */}
      {flow.nodes.length > 0 && (
        <MiniMap
          // 尺寸与定视角时让出的角同源（lib/initialViewport）
          style={{ width: MINIMAP_SIZE.width, height: MINIMAP_SIZE.height }}
          pannable
          zoomable
          position="bottom-right"
          nodeClassName={minimapNodeClass}
          className="overflow-hidden rounded-md border border-border"
        />
      )}
      <GestureHint />
      {children}
    </ReactFlow>
  );
}
