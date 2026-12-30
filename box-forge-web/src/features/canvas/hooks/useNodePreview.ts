import { useQuery } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { previewNodeRun } from "../api";
import type { CanvasRunPreview } from "../types";
import { useCanvasStamp } from "./useCanvasState";
import { useDebouncedValue } from "./useDebouncedValue";

export const PREVIEW_DEBOUNCE_MS = 600;

/**
 * 浮层里的「还不能生成」提示（D4）：服务端预检，与真正运行同一份检查。影响检查结果的写入被确认（内容、连线、
 * 节点名；挪位置不算）或状态变了才重查，防抖 0.6 秒；同一节点换键时保留上一次结果，提示不闪；换了节点不沿用
 * 上一个节点的问题清单。只读画布不查。
 * 浮层每次打开（挂载）都重查一次：素材被删、权限被收回不改画布版本，缓存的结果会过时（先显示缓存，不闪）。
 */
export function useNodePreview(canvasId: string, nodeId: string | null, enabled: boolean) {
  const stamp = useDebouncedValue(useCanvasStamp(canvasId), PREVIEW_DEBOUNCE_MS);
  return useQuery({
    queryKey: [...QUERY_KEYS.canvasPreview.key, canvasId, nodeId ?? "", stamp],
    queryFn: () => previewNodeRun(canvasId, nodeId as string),
    enabled: enabled && nodeId !== null,
    staleTime: Infinity,
    refetchOnMount: "always",
    // 只在同一画布、同一节点的新旧查询之间沿用（键的第 3、4 段是画布与节点 id）
    placeholderData: (previous: CanvasRunPreview | undefined, previousQuery) =>
      previousQuery?.queryKey[2] === canvasId && previousQuery.queryKey[3] === (nodeId ?? "") ? previous : undefined,
  });
}
