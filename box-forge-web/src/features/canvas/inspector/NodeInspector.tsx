import { useInternalNode, useStore, useViewport } from "@xyflow/react";
import { ChevronDown, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState, type AnimationEvent, type MouseEvent } from "react";
import { IconButton } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { Hint } from "../components/Hint";
import { useCanvasEditor, useCanvasUi, useCanvasUiStore } from "../editor/CanvasEditorContext";
import type { CanvasUiState } from "../editor/canvasUiStore";
import { focusUndoLater } from "../editor/focusUndo";
import { useDeleteNode } from "../editor/useDeleteSelection";
import { isGenerateNode } from "../lib/generateNodes";
import { INSPECTOR_WIDTH, inspectorInsets, placeInspector } from "../lib/inspectorPlacement";
import { NODE_SPECS } from "../lib/nodeRegistry";
import { TONE_CHIP_CLASS } from "../lib/nodeTone";
import { useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasNode } from "../types";
import { AssetInspector } from "./AssetInspector";
import { DropdownInspector } from "./DropdownInspector";
import { GenerateInspector } from "./GenerateInspector";
import { NameField } from "./NameField";
import { RunBar } from "./sections/RunBar";
import { TextInspector } from "./TextInspector";
import { useInspectorEscape, useOpenRequest } from "./useOpenRequest";

const PANE_MARGIN = 12;
/** 收起动画 180ms；动画事件没来（被系统关掉等）时最多再等这么久就卸下。 */
const EXIT_FALLBACK_MS = 260;
/**
 * 该给哪个节点弹浮层：明确打开过（点一下、新建、定位）且仍是唯一选中的节点；拖动、框选只改变选中，不弹。
 * 卡片上的下拉或连线菜单开着时先让开（同一时刻只有一层弹层）。
 */
function inspectorTarget(state: CanvasUiState): string | null {
  const id = state.inspectorFor;
  if (id === null || state.cardMenuFor !== null || state.connectMenu !== null) return null;
  return state.selectedNodeIds.size === 1 && state.selectedNodeIds.has(id) ? id : null;
}

function InspectorBody({ nodeId, node, readonly }: { nodeId: string; node: CanvasNode; readonly: boolean }) {
  switch (node.type) {
    case "text":
      return <TextInspector nodeId={nodeId} kind="text" text={node.data.text} readonly={readonly} />;
    case "note":
      return <TextInspector nodeId={nodeId} kind="note" text={node.data.text} readonly={readonly} />;
    case "dropdown":
      return <DropdownInspector nodeId={nodeId} data={node.data} readonly={readonly} />;
    case "upload":
    case "library":
      return <AssetInspector nodeId={nodeId} node={node} readonly={readonly} />;
    default:
      return <GenerateInspector nodeId={nodeId} node={node} readonly={readonly} />;
  }
}

interface PanelProps {
  nodeId: string;
  node: CanvasNode;
  readonly: boolean;
  /** 正在收起：播完动画再卸下，这期间不接收操作、读屏不读。 */
  closing: boolean;
  onExited: () => void;
}

/**
 * 浮层顶部的「删除节点」（只在能改的画布与模版编辑器里有）：与 Delete 同一套写入，顶部提示可以撤销，浮层随选中清空收起。
 * 用键盘按下时焦点交给顶栏「撤销」（同多选操作条的删除）；用鼠标点的不挪，免得「撤销」的悬停说明和顶部提示说两遍。
 */
function DeleteNodeButton({ nodeId }: { nodeId: string }) {
  const deleteNode = useDeleteNode();
  const onClick = (event: MouseEvent) => {
    // 键盘（回车 / 空格）按下按钮产生的 click 没有点击次数（detail = 0）
    const handOff = event.detail === 0;
    if (deleteNode(nodeId) && handOff) focusUndoLater();
  };
  return (
    <Hint label="删除节点（Delete）">
      <IconButton size="sm" variant="danger" label="删除节点" onClick={onClick}>
        <Trash2 size={14} />
      </IconButton>
    </Hint>
  );
}

function InspectorPanel({ nodeId, node, readonly, closing, onExited }: PanelProps) {
  const { templateEdit = false } = useCanvasEditor();
  const ui = useCanvasUiStore();
  const internal = useInternalNode(nodeId);
  const { x, y, zoom } = useViewport();
  const paneWidth = useStore((s) => s.width);
  const paneHeight = useStore((s) => s.height);
  const [collapsed, setCollapsed] = useState(false);
  const [panelHeight, setPanelHeight] = useState(0);
  const [section, setSection] = useState<HTMLElement | null>(null);
  useOpenRequest(nodeId, node.type, readonly, closing, section);
  const onKeyDown = useInspectorEscape(nodeId);
  const measureRef = useCallback((element: HTMLElement | null) => {
    setSection(element);
    if (!element) return;
    // 量外框高度（含 1px 边框）：纵向收进视口时离底边恰好 12
    const observer = new ResizeObserver(([entry]) =>
      setPanelHeight(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(onExited, EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [closing, onExited]);
  if (!internal) return null;

  const spec = NODE_SPECS[node.type];
  const Icon = spec.icon;
  // 节点在屏幕上的位置（画布区内的坐标）：跟着平移、缩放、拖动走
  const box = {
    left: internal.internals.positionAbsolute.x * zoom + x,
    top: internal.internals.positionAbsolute.y * zoom + y,
    width: (internal.measured.width ?? spec.width) * zoom,
    height: (internal.measured.height ?? 0) * zoom,
  };
  // 可编辑时左边有悬浮工具栏：浮层放左侧时不压住它
  const place = placeInspector(
    box,
    { width: paneWidth, height: paneHeight },
    { width: INSPECTOR_WIDTH, height: panelHeight },
    inspectorInsets(readonly),
  );
  const onAnimationEnd = (event: AnimationEvent<HTMLElement>) => {
    if (closing && event.target === event.currentTarget) onExited();
  };

  return (
    <section
      ref={measureRef}
      role="region"
      aria-label={`「${node.name}」的设置`}
      data-canvas-inspector
      aria-hidden={closing || undefined}
      inert={closing}
      data-state={closing ? "closed" : "open"}
      data-side={place.side}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onAnimationEnd={onAnimationEnd}
      style={{
        left: place.left,
        top: place.top,
        width: INSPECTOR_WIDTH,
        maxHeight: Math.max(0, paneHeight - PANE_MARGIN * 2),
      }}
      className={cx(
        "absolute z-10 flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-elev-3 outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
        closing ? "pointer-events-none animate-out fade-out-0 zoom-out-95 fill-mode-forwards" : "animate-in fade-in-0 zoom-in-95",
      )}
    >
      <header className={cx("flex shrink-0 items-center gap-1 py-1.5 pl-2.5 pr-1.5", !collapsed && "border-b border-border")}>
        <span
          aria-hidden
          className={cx("mr-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md", TONE_CHIP_CLASS[spec.tone])}
        >
          <Icon size={13} strokeWidth={2} />
        </span>
        <NameField key={node.name} nodeId={nodeId} name={node.name} readonly={readonly} />
        {!readonly && <DeleteNodeButton nodeId={nodeId} />}
        <IconButton size="sm" label={collapsed ? "展开" : "收起"} aria-expanded={!collapsed} onClick={() => setCollapsed((v) => !v)}>
          <ChevronDown
            size={14}
            className={cx("transition-transform duration-short ease-move", collapsed && "-rotate-90")}
          />
        </IconButton>
        <IconButton size="sm" label="关闭" onClick={() => ui.getState().dismissInspector(nodeId)}>
          <X size={14} />
        </IconButton>
      </header>
      {!collapsed && (
        <div data-inspector-body className="forge-scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
          <InspectorBody nodeId={nodeId} node={node} readonly={readonly} />
        </div>
      )}
      {/* 运行栏在滚动区之外：内容再长也吸在浮层底部 */}
      {!collapsed && !readonly && !templateEdit && isGenerateNode(node) && <RunBar nodeId={nodeId} />}
    </section>
  );
}

interface Shown {
  id: string;
  node: CanvasNode;
  /** 每次打开一个新编号：收起途中又打开同一个节点时也重新挂载（重新播放打开动画、清掉上次的临时状态）。 */
  session: number;
  closing: boolean;
}

/** 下一刻该显示什么：打开 / 跟随内容 / 开始收起 / 收起中又打开。没有变化时原样返回。 */
function nextShown(shown: Shown | null, openId: string | null, node: CanvasNode | undefined): Shown | null {
  if (openId && node) {
    if (!shown || shown.id !== openId || shown.closing) {
      return { id: openId, node, session: (shown?.session ?? 0) + 1, closing: false };
    }
    return shown.node === node ? shown : { ...shown, node };
  }
  return shown && !shown.closing ? { ...shown, closing: true } : shown;
}

/**
 * 就近编辑浮层（spec §9.4）：点一下节点（或新建、定位到它）时贴着节点弹出，拖动、框选不弹；优先右侧，放不下换左侧，都放不下贴视口内；
 * 跟着画布平移缩放走；内容过长在浮层内部滚动；开合 180ms 中心 fade + zoom。只读画布里只看不改。
 * 挂在 React Flow 画布层之外（EditorSurface 里与 FlowCanvas 并列）：在浮层上按下、松手、滚动都不会被当成画布操作。
 */
export function NodeInspector() {
  const { readonly } = useCanvasEditor();
  const target = useCanvasUi(inspectorTarget);
  const node = useCanvasDocument((s) => (target ? s.snapshot.nodes[target] : undefined));
  // 关掉时留着最后一份内容，播完收起动画再卸下（与连线菜单同一做法）
  const [shown, setShown] = useState<Shown | null>(null);
  const next = nextShown(shown, target, node);
  if (next !== shown) setShown(next);
  const onExited = useCallback(() => setShown((current) => (current?.closing ? null : current)), []);
  if (!next) return null;
  return (
    <InspectorPanel
      key={`${next.id}:${next.session}`}
      nodeId={next.id}
      node={next.node}
      readonly={readonly}
      closing={next.closing}
      onExited={onExited}
    />
  );
}
