import { createContext, useContext } from "react";
import { useStore, type StoreApi } from "zustand";
import type { CanvasUiState } from "./canvasUiStore";

export interface CanvasEditorValue {
  canvasId: string;
  readonly: boolean;
  maxNodes: number;
  /**
   * 模版编辑器（第 4 批 4b，C54）：能改流程与配置，但不能运行、不能上传或从作品里换素材（E7）；示例只能移除。
   * 只由模版编辑器给；不给 = 画布编辑页 / 只读查看，行为不变。
   */
  templateEdit?: boolean;
}

export const CanvasEditorContext = createContext<CanvasEditorValue | null>(null);
export const CanvasUiContext = createContext<StoreApi<CanvasUiState> | null>(null);

export function useCanvasEditor(): CanvasEditorValue {
  const value = useContext(CanvasEditorContext);
  if (!value) throw new Error("useCanvasEditor must be used inside CanvasEditor");
  return value;
}

export function useCanvasUiStore(): StoreApi<CanvasUiState> {
  const store = useContext(CanvasUiContext);
  if (!store) throw new Error("useCanvasUiStore must be used inside CanvasEditor");
  return store;
}

/** 选择器只返回 store 里的现成引用或基本值。 */
export function useCanvasUi<T>(selector: (state: CanvasUiState) => T): T {
  return useStore(useCanvasUiStore(), selector);
}
