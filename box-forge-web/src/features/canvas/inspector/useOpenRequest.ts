import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useCallback, useEffect, useRef, type KeyboardEvent } from "react";
import { prefersReducedMotion } from "../../../lib/motion";
import { useCanvasUi, useCanvasUiStore } from "../editor/CanvasEditorContext";
import { INSPECTOR_WIDTH, inspectorInsets, inspectorPan } from "../lib/inspectorPlacement";
import { estimatedCardHeight, NODE_SPECS } from "../lib/nodeRegistry";
import type { CanvasNode } from "../types";

/** 打开时为让出节点平移视口的过渡（与浮层开合同为 180ms）；系统设置了减少动态效果时直接到位。 */
const PAN_MS = 180;
/** 能打字的输入框（不含勾选、单选、滑杆、按钮这些）。 */
const TEXT_ENTRY_SELECTORS = [
  "textarea",
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"])',
  '[contenteditable="true"]',
];
const TEXT_ENTRY = TEXT_ENTRY_SELECTORS.join(", ");
/** 浮层正文里能直接打字的：文本框、提示词编辑区、单行输入框（只读、置灰的不算）。 */
const EDITABLE = TEXT_ENTRY_SELECTORS.map((selector) => `${selector}:not([disabled]):not([readonly])`).join(", ");

/** 键盘打开时焦点落在哪：正文第一个可编辑项；没有时落在节点名称；只读查看连名称也不能改时落在浮层本身。 */
function focusStart(section: HTMLElement): void {
  const target =
    section.querySelector("[data-inspector-body]")?.querySelector<HTMLElement>(EDITABLE) ??
    section.querySelector<HTMLElement>("[data-inspector-name]") ??
    section;
  target.scrollIntoView?.({ block: "nearest" });
  target.focus({ preventScroll: true });
}

/**
 * 浮层挂上那一刻照办打开时的要求，只办一次：放不下就平移一次视口让出节点（节点被挤到视口外时先移进来；
 * 之后拖动、缩放不再追着平移；调用方已放好视角的不平移），用键盘打开时把焦点交进浮层。
 * 浮层开着时又用键盘请求（卡片上再按回车）：只移焦点。
 */
export function useOpenRequest(
  nodeId: string,
  type: CanvasNode["type"],
  readonly: boolean,
  closing: boolean,
  section: HTMLElement | null,
): void {
  const ui = useCanvasUiStore();
  const flow = useReactFlow();
  const flowStore = useStoreApi();
  const request = useCanvasUi((s) => (s.inspectorRequest?.nodeId === nodeId ? s.inspectorRequest : null));
  const opened = useRef(false);
  useEffect(() => {
    if (!section || closing) return;
    if (!opened.current) {
      opened.current = true;
      const internal = flow.getInternalNode(nodeId);
      const { width, height } = flowStore.getState();
      if (internal && width > 0 && !request?.placed) {
        const { x, y, zoom } = flow.getViewport();
        // 还没量到的卡片（刚建、在视口外没渲染）按卡片宽度与估计高度算
        const box = {
          left: internal.internals.positionAbsolute.x * zoom + x,
          top: internal.internals.positionAbsolute.y * zoom + y,
          width: (internal.measured.width ?? NODE_SPECS[type].width) * zoom,
          height: (internal.measured.height ?? estimatedCardHeight(type)) * zoom,
        };
        const pan = inspectorPan(box, { width, height }, INSPECTOR_WIDTH, inspectorInsets(readonly));
        if (pan) void flow.setViewport({ x: x + pan.x, y: y + pan.y, zoom }, { duration: prefersReducedMotion() ? 0 : PAN_MS });
      }
    }
    if (!request) return;
    if (request.focus) focusStart(section);
    ui.getState().settleInspectorRequest(request.seq);
  }, [section, closing, request, flow, flowStore, nodeId, type, readonly, ui]);
}

/**
 * 浮层上的 Esc，分两层（最上层先关）：
 * - 焦点在输入框里：输入框先按自己的规则办（放弃还没存的这一段、离开输入框），这里只把焦点落到浮层本身，浮层不关，
 *   用户当场看得到文字退回；
 * - 焦点在浮层的其他地方：关掉浮层，焦点回到这张卡片（节点仍选中）。
 * 浮层里的下拉、提及菜单已经拦下的 Esc 不算；输入法组字中的 Esc 只作用于候选。拦下后全局快捷键的 Esc（清空选中）不再触发。
 */
export function useInspectorEscape(nodeId: string): (event: KeyboardEvent<HTMLElement>) => void {
  const ui = useCanvasUiStore();
  const flowStore = useStoreApi();
  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      const section = event.currentTarget;
      const target = event.target;
      if (target instanceof HTMLElement && target !== section && target.matches(TEXT_ENTRY)) {
        section.focus({ preventScroll: true });
        return;
      }
      flowStore.getState().domNode?.querySelector<HTMLElement>(`.react-flow__node[data-id="${nodeId}"]`)?.focus();
      ui.getState().dismissInspector(nodeId);
    },
    [flowStore, nodeId, ui],
  );
}
