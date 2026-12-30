import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { getCanvas } from "../api";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";
import { syncCanvasInLists } from "./useCanvasMutations";

/**
 * 编辑页读一次画布；之后画布内容由画布推送保持最新（store.adopt），不定时重读。
 * 名称、业务项目不走推送：可编辑的画布在切回页签时重读一次，另一个页签改的名字回来就能看到；
 * 只读查看不重读（每次打开都会记一条查看记录）。读到的名称、项目同步进侧栏与首页的列表缓存。
 */
export function useCanvasDoc(canvasId: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...QUERY_KEYS.canvasDoc.key, canvasId],
    queryFn: async () => {
      const doc = await getCanvas(canvasId);
      syncCanvasInLists(queryClient, doc);
      return doc;
    },
    staleTime: Infinity,
    refetchOnWindowFocus: (query) => (query.state.data && !query.state.data.readonly ? "always" : false),
    // 打不开（已删除 / 暂时没有访问权限）重试也没用
    retry: (count, error) => !isCanvasUnavailable(error) && count < 2,
  });
}
