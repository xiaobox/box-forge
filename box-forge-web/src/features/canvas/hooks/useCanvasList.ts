import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { listCanvases } from "../api";

export const SIDEBAR_PAGE_SIZE = 30;
/** 首页「最近画布」最多显示几张（PRD 图 1：最近画布与模版库同屏）；多取一张只为判断后面还有没有。 */
export const RECENT_SHOWN = 6;

export function useCanvasSidebarList(q: string) {
  return useInfiniteQuery({
    queryKey: [...QUERY_KEYS.canvasList.key, "sidebar", q],
    queryFn: ({ pageParam }) =>
      listCanvases({ q: q || undefined, cursor: pageParam ?? undefined, limit: SIDEBAR_PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    staleTime: 30_000,
    // 换关键词时先留着上一份列表，不闪骨架
    placeholderData: keepPreviousData,
  });
}

export function useRecentCanvases() {
  return useQuery({
    queryKey: [...QUERY_KEYS.canvasList.key, "recent"],
    queryFn: () => listCanvases({ limit: RECENT_SHOWN + 1, includeThumbnail: true }),
    staleTime: 30_000,
    select: (page) => ({ items: page.items.slice(0, RECENT_SHOWN), hasMore: page.items.length > RECENT_SHOWN }),
  });
}
