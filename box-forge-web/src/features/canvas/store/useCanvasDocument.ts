import { useContext } from "react";
import { useStore, type StoreApi } from "zustand";
import { CanvasDocContext } from "./canvasDocContext";
import type { CanvasDocState } from "./canvasDocStore";

export function useCanvasDocStore(): StoreApi<CanvasDocState> {
  const store = useContext(CanvasDocContext);
  if (!store) throw new Error("useCanvasDocStore must be used inside CanvasDocProvider with a loaded canvas");
  return store;
}

/** 读画布文档 store；选择器只返回 store 里的现成引用或基本值，别在里面新建对象。 */
export function useCanvasDocument<T>(selector: (state: CanvasDocState) => T): T {
  return useStore(useCanvasDocStore(), selector);
}
