import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { getCanvas } from "../api";
import { useCanvasDoc } from "../hooks/useCanvasDoc";
import { createRunEventHandlers } from "../hooks/useCanvasState";
import { syncCanvasInLists } from "../hooks/useCanvasMutations";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";
import type { CanvasDocDeps } from "../store/canvasDocStore";

/**
 * 编辑页与管理员只读页共用（第 4 批 C55）：读一次画布、「画布打不开了」的通知、整份重读回写列表、推送上的运行事件。
 * gone = 写入 / 整份重读回 404 或 403、事件流说已删除（经 store 同一个入口通知一次），或切回页签重读时发现打不开了。
 */
export function useCanvasPage(canvasId: string) {
  const query = useCanvasDoc(canvasId);
  const queryClient = useQueryClient();
  // store 只在建立时读一次 deps，回调按画布保持稳定
  const [goneId, setGoneId] = useState<string | null>(null);
  const onGone = useCallback(() => {
    setGoneId(canvasId);
    void queryClient.invalidateQueries({ queryKey: [...QUERY_KEYS.canvasDoc.key, canvasId], refetchType: "none" });
  }, [canvasId, queryClient]);
  // 整份重读读到的名称、业务项目也放回缓存：顶栏、侧栏与首页跟着更新
  const fetchDoc = useCallback(async () => {
    const next = await getCanvas(canvasId);
    queryClient.setQueryData([...QUERY_KEYS.canvasDoc.key, canvasId], next);
    syncCanvasInLists(queryClient, next);
    return next;
  }, [canvasId, queryClient]);
  const deps = useMemo<Partial<CanvasDocDeps>>(() => ({ onGone, fetchDoc }), [onGone, fetchDoc]);
  // 推送上的运行事件 patch 状态缓存；站内换画布时组件不重挂，按画布重建，旧的在清理时停用；
  // 挂上时启用（StrictMode 先卸后挂会对同一组处理器先停用再启用）
  const runEvents = useMemo(() => createRunEventHandlers(queryClient, canvasId), [queryClient, canvasId]);
  useEffect(() => {
    runEvents.activate();
    return () => runEvents.dispose();
  }, [runEvents]);
  // 切回页签重读时发现画布打不开了（手上还有画布）也算打不开；别的出错（网络）留在页面上
  const goneOnRefetch = query.isError && query.data !== undefined && isCanvasUnavailable(query.error);
  return { query, gone: goneId === canvasId || goneOnRefetch, deps, runEvents };
}
