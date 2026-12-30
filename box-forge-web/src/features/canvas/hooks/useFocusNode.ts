import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useCallback } from "react";
import { useCanvasEditor, useCanvasUiStore } from "../editor/CanvasEditorContext";
import { INSPECTOR_WIDTH, inspectorInsets, panToFitInspector } from "../lib/inspectorPlacement";
import { estimatedCardHeight, NODE_SPECS } from "../lib/nodeRegistry";
import { useCanvasDocStore } from "../store/useCanvasDocument";

/**
 * 定位到一个节点：只选中它并打开浮层，平移到画面中央、缩放不变；居中后浮层左右都放不下时，居中那一下就让出浮层的位置
 * （一次到位，浮层打开时不再另外平移）。focus：焦点交进浮层（问题清单定位这类键盘流程）。
 */
export function useFocusNode(): (nodeId: string, opts?: { focus?: boolean }) => void {
  const ui = useCanvasUiStore();
  const flow = useReactFlow();
  const flowStore = useStoreApi();
  const docStore = useCanvasDocStore();
  const { readonly } = useCanvasEditor();
  return useCallback(
    (nodeId: string, opts: { focus?: boolean } = {}) => {
      const node = flow.getInternalNode(nodeId);
      ui.getState().selectAndOpen(nodeId, { focus: opts.focus, placed: !!node });
      if (!node) return;
      const zoom = flow.getZoom();
      const { width, height } = flowStore.getState();
      const { x, y } = node.internals.positionAbsolute;
      // 在视口外、从没渲染过的卡片没有量到尺寸：按卡片宽度与估计高度算（与浮层打开时的让位同一口径）
      const type = docStore.getState().snapshot.nodes[nodeId]?.type;
      const nodeWidth = node.measured.width ?? (type ? NODE_SPECS[type].width : 0);
      const nodeHeight = node.measured.height ?? (type ? estimatedCardHeight(type) : 0);
      // 居中之后节点在屏幕上的横向位置：浮层左右都放不下时，按让位规则再挪一点（屏幕像素换回画布坐标）
      const centered = { left: width / 2 - (nodeWidth * zoom) / 2, top: 0, width: nodeWidth * zoom, height: 0 };
      const insets = inspectorInsets(readonly);
      const shift = width > 0 ? (panToFitInspector(centered, { width, height }, INSPECTOR_WIDTH, insets) ?? 0) : 0;
      void flow.setCenter(x + nodeWidth / 2 - shift / zoom, y + nodeHeight / 2, { zoom, duration: 240 });
    },
    [docStore, flow, flowStore, readonly, ui],
  );
}
