import { useCallback } from "react";
import { deleteElementsOps } from "../lib/opBuilders";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import { useCanvasUiStore } from "./CanvasEditorContext";

type DocStore = ReturnType<typeof useCanvasDocStore>;
type UiStore = ReturnType<typeof useCanvasUiStore>;

/** 一次写入「删除」：连到这些节点的线一起删、引用解绑，可撤销，删完清空选中。返回删掉了几个节点（没有写入时为 null）。 */
function deleteElements(store: DocStore, ui: UiStore, nodeIds: string[], edgeIds: string[]): number | null {
  const snapshot = store.getState().snapshot;
  const ops = deleteElementsOps(snapshot, nodeIds, edgeIds);
  if (ops.length === 0 || !store.getState().commit(ops, { label: "删除" })) return null;
  ui.getState().clearSelection();
  return nodeIds.filter((id) => id in snapshot.nodes).length;
}

/**
 * 删掉选中的节点与连线（见 deleteElements）。
 * Delete / Backspace 与多选操作条的「删除」共用这一份。一次删掉两个以上节点时在画布顶部说一句可以撤销。
 * 返回有没有写入（选中为空、或写入被拦下时为 false）。
 */
export function useDeleteSelection(): () => boolean {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  return useCallback(() => {
    const { selectedNodeIds, selectedEdgeIds } = ui.getState();
    const removed = deleteElements(store, ui, [...selectedNodeIds], [...selectedEdgeIds]);
    if (removed === null) return false;
    if (removed >= 2) ui.getState().showHint(`已删除 ${removed} 个节点，可以撤销`);
    return true;
  }, [store, ui]);
}

/**
 * 节点浮层的「删除节点」：与 Delete 删单个节点同一套写入（见 deleteElements），只删这个节点和连到它的线；
 * 入口是个按钮，删完在画布顶部说「已删除「名称」，可以撤销」（键盘删单个照旧不说）。返回有没有写入。
 */
export function useDeleteNode(): (nodeId: string) => boolean {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  return useCallback(
    (nodeId: string) => {
      const name = store.getState().snapshot.nodes[nodeId]?.name;
      if (deleteElements(store, ui, [nodeId], []) === null) return false;
      ui.getState().showHint(`已删除「${name}」，可以撤销`);
      return true;
    },
    [store, ui],
  );
}
