import { useEffect } from "react";
import { canvasShortcut, isApplePlatform } from "../lib/shortcuts";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import { useCanvasUiStore } from "./CanvasEditorContext";
import { useDeleteSelection } from "./useDeleteSelection";

/** 输入框里的 ⌘Z / Backspace 归输入框自己。 */
function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable='true']");
}

/** 焦点在弹窗或菜单里：按键归它们。 */
function isInsideOverlay(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
}

/** 焦点在就近浮层里（按钮、单选圆点上）：Delete / Backspace 不删它正在编辑的节点。 */
function isInsideInspector(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest("[data-canvas-inspector]");
}

/**
 * 编辑页快捷键（spec §9.3）：撤销 / 重做（Mac ⌘Z / ⇧⌘Z，其他系统 Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y）、
 * Delete / Backspace 删除选中的节点与连线（一次写入，可撤销；与多选操作条的「删除」同一套）、Esc 取消选中。只在可编辑的画布上挂。
 */
export function useCanvasShortcuts(): void {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const deleteSelection = useDeleteSelection();
  useEffect(() => {
    const apple = isApplePlatform();
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target) || isInsideOverlay(event.target)) return;
      const action = canvasShortcut(event, apple);
      if (action) {
        event.preventDefault();
        if (action === "undo") store.getState().undo();
        else store.getState().redo();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (isInsideInspector(event.target)) return;
        const { selectedNodeIds, selectedEdgeIds } = ui.getState();
        if (selectedNodeIds.size === 0 && selectedEdgeIds.size === 0) return;
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (event.key === "Escape") ui.getState().clearSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteSelection, store, ui]);
}
