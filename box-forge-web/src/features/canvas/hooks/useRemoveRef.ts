import { useCallback } from "react";
import { removeRefOps, type RefSlot } from "../lib/generateOps";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { Ref } from "../types";

/** 槽位里一件素材的「移除附件 / 断开连线」：一次写入、一步撤销（ImageStrip / VideoSlots / OverflowList 共用）。 */
export function useRemoveRef(nodeId: string, slot: RefSlot): (index: number, ref: Ref) => void {
  const store = useCanvasDocStore();
  return useCallback(
    (index, ref) => {
      const ops = removeRefOps(store.getState().snapshot, nodeId, slot, index);
      if (ops.length > 0) store.getState().commit(ops, { label: "edge" in ref ? "断开连线" : "移除附件" });
    },
    [store, nodeId, slot],
  );
}
