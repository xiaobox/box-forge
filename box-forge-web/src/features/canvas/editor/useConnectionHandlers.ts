import { useQueryClient } from "@tanstack/react-query";
import { useReactFlow, type Connection, type Edge, type FinalConnectionState, type OnConnectStartParams } from "@xyflow/react";
import { useCallback, useEffect, useRef } from "react";
import { readCachedCanvasModels } from "../hooks/useCanvasModels";
import { resolveConnectionEnd } from "../lib/connectionEnd";
import { compatibleNewNodeTypes, connectionProblem, outputMedia } from "../lib/connectionRules";
import { newElementId } from "../lib/ids";
import { connectOps } from "../lib/opBuilders";
import { videoModelSwitch } from "../lib/textVideo";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import { useCanvasEditor, useCanvasUiStore } from "./CanvasEditorContext";

/** 从输出端拖线途中，画布顶上的说明。 */
export const DRAG_HINT = "松在空白处可以新建并连上";

function pointerOf(event: MouseEvent | TouchEvent): { x: number; y: number } {
  if ("changedTouches" in event) {
    const touch = event.changedTouches[0];
    return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 };
  }
  return { x: event.clientX, y: event.clientY };
}

/** 松手处的元素：鼠标用事件目标；触摸的目标永远是起点，按坐标再找一次。 */
function elementAt(event: MouseEvent | TouchEvent, point: { x: number; y: number }): Element | null {
  if ("changedTouches" in event) return document.elementFromPoint(point.x, point.y);
  return event.target instanceof Element ? event.target : null;
}

/**
 * 松手落在哪个节点上：指针压在卡片上以那张卡片为准；没压在卡片上、但松手在空白画布上且在连线半径里靠近某个输入端时，
 * 按那个节点判断。靠近的是别的节点的输出端不算（那是想在它旁边的空白处新建）；
 * 松手在工具栏、小地图、缩放控件这些浮层上也不算（哪怕浮层下面挨着一个输入端）。
 */
function dropNodeId(element: Element | null, onPane: boolean, state: FinalConnectionState): string | null {
  const underPointer = element?.closest(".react-flow__node")?.getAttribute("data-id");
  if (underPointer) return underPointer;
  if (!onPane) return null;
  return state.toHandle?.type === "target" ? (state.toNode?.id ?? null) : null;
}

/**
 * 拖线（spec §9.3 / PRD §6.3）：拖到能接的输入端直接连上（端口按同一套规则点亮）；松手在卡片上按规则连或在指针旁说原因；
 * 松手在空白处弹「从『X』连出」菜单；松手在工具栏、小地图等浮层上或拖回自己什么也不做。
 * 从输出端拖线途中画布顶上常驻一句「松在空白处可以新建并连上」（只在这个源节点确实能新建下游时），松手先收起它（只收这一句，拖线途中别处换上的提示不动），
 * 被拦时的原因随后照常出现。松手事件万一丢了（窗口失焦、指针在别处抬起或被系统取消、按 Esc）也收起这一句；
 * 这几个监听只在这句常驻期间挂着，收起即卸下。
 */
export function useConnectionHandlers() {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const { readonly } = useCanvasEditor();
  const { screenToFlowPosition } = useReactFlow();
  const queryClient = useQueryClient();
  /** 收起本次拖线的常驻提示并卸下兜底监听；没有常驻提示时为空。 */
  const endDragHint = useRef<(() => void) | null>(null);

  useEffect(() => () => endDragHint.current?.(), []);

  const connect = useCallback(
    (sourceId: string, targetId: string) => {
      const snapshot = store.getState().snapshot;
      const ops = connectOps(snapshot, newElementId(), sourceId, targetId);
      // 视频连到文本生成：当前模型不能看视频时顺手换成能看的，同一次写入（spec 2026-10-12 K-V7）
      const { catalog, models } = readCachedCanvasModels(queryClient);
      const switched =
        outputMedia(snapshot.nodes[sourceId]) === "video" ? videoModelSwitch(targetId, snapshot.nodes[targetId], catalog, models) : null;
      if (store.getState().commit([...ops, ...(switched?.ops ?? [])], { label: "连线" }) && switched) {
        ui.getState().showHint(switched.hint);
      }
    },
    [queryClient, store, ui],
  );

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => connectionProblem(store.getState().snapshot, connection.source, connection.target) === null,
    [store],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (isValidConnection(connection)) connect(connection.source, connection.target);
    },
    [connect, isValidConnection],
  );

  const onConnectStart = useCallback(
    (_event: MouseEvent | TouchEvent, params: OnConnectStartParams) => {
      endDragHint.current?.();
      ui.getState().closeConnectMenu();
      // 只在松到空白处确实能新建下游时说这句（还不知道媒体类型的上传 / 资源库拖出去建不了任何节点）
      const canCreate =
        params.handleType === "source" &&
        !!params.nodeId &&
        compatibleNewNodeTypes(store.getState().snapshot, params.nodeId).length > 0;
      if (readonly || !canCreate) {
        ui.getState().clearHint();
        return;
      }
      ui.getState().showHint(DRAG_HINT, null, { sticky: true });
      const key = ui.getState().hint?.key;
      function onKeyDown(event: KeyboardEvent) {
        if (event.key === "Escape") end();
      }
      function end() {
        if (ui.getState().hint?.key === key) ui.getState().clearHint();
        window.removeEventListener("blur", end);
        window.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("pointerup", end, true);
        document.removeEventListener("pointercancel", end, true);
        if (endDragHint.current === end) endDragHint.current = null;
      }
      window.addEventListener("blur", end);
      window.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("pointerup", end, true);
      document.addEventListener("pointercancel", end, true);
      endDragHint.current = end;
    },
    [readonly, store, ui],
  );

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      endDragHint.current?.();
      // isValid：React Flow 已在端口上连好（走 onConnect）
      if (state.isValid || !state.fromNode || state.fromHandle?.type !== "source") return;
      const sourceId = state.fromNode.id;
      const snapshot = store.getState().snapshot;
      // 拖线途中起点被别处删掉了（另一个页签、整份重读）：这根线已经没有来处，松手什么也不做
      if (!snapshot.nodes[sourceId]) return;
      const point = pointerOf(event);
      const element = elementAt(event, point);
      const onPane = !!element?.closest(".react-flow__pane");
      const action = resolveConnectionEnd(snapshot, sourceId, { nodeId: dropNodeId(element, onPane, state), onPane });
      if (action.kind === "connect") connect(sourceId, action.targetId);
      else if (action.kind === "hint") ui.getState().showHint(action.text, point);
      else if (action.kind === "menu") {
        ui.getState().openConnectMenu({ sourceId, screen: point, flow: screenToFlowPosition(point) });
      }
    },
    [connect, screenToFlowPosition, store, ui],
  );

  return { isValidConnection, onConnect, onConnectStart, onConnectEnd };
}
