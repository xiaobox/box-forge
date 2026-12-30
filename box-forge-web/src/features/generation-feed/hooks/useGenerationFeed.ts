import { useEffect, useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { listGenerations } from "../../text-to-image/api";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import type { Generation, GenerationKind } from "../../../lib/types";
import { isFeedVisible } from "../../../shared/generations/feedVisibility";

export const FEED_PAGE_SIZE = 20;

type Cursor = { before: string; before_id: string } | undefined;

/**
 * 生成页作品流的数据层（spec 2026-08-27-generation-feed §2「数据源」）：
 * 与我的作品的 useLibraryQuery 是兄弟不是复用——它内置筛选 state、恒 has_outputs:true，
 * 在途 / 失败行进不来。这里带 feed_visible（服务端按「在途 / 失败 / 有存活产物」过滤，
 * 生产实测产物全删的 succeeded 行占最近 100 条的 95%），前端仍按 isFeedVisible 兜底
 * （行状态可能在拉取与渲染之间变化），整页过滤后全空且还有下一页时自动续拉。
 *
 * 不设 maxPages：出炉记录是单向、要能回看顶部的列表，折叠的天组又很矮，sentinel 会
 * 连续翻页；2026-08-28 生产实测 maxPages: 8 把最新的页踢出缓存 → 顶部天组消失、行数归零、
 * 骨架屏重挂、滚动归零（"页面晃动、内容不一样"）。
 */
export function useGenerationFeed({ kinds }: { kinds: readonly GenerationKind[] }) {
  const kindList = useMemo(() => [...kinds], [kinds]);
  const queryKey = useMemo(
    () => [...QUERY_KEYS.generationFeed.key, { kinds: kindList }] as const,
    [kindList],
  );

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      listGenerations({
        limit: FEED_PAGE_SIZE,
        before: pageParam?.before,
        before_id: pageParam?.before_id,
        kind: kindList,
        feed_visible: true,
      }),
    initialPageParam: undefined as Cursor,
    getNextPageParam: (lastPage): Cursor => {
      if (lastPage.length < FEED_PAGE_SIZE) return undefined;
      const last = lastPage[lastPage.length - 1];
      return last ? { before: last.created_at, before_id: last.id } : undefined;
    },
    getPreviousPageParam: () => undefined,
    // 完成事件（useNotificationStream）失效 ["generations"] 前缀即时重拉；这里只是兜底。
    refetchInterval: 300_000,
  });

  const all = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: Generation[] = [];
    for (const g of all) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      if (isFeedVisible(g)) out.push(g);
    }
    return out;
  }, [all]);

  const { isLoading, isFetchingNextPage, hasNextPage, fetchNextPage } = query;
  useEffect(() => {
    if (isLoading || isFetchingNextPage || !hasNextPage) return;
    if (rows.length > 0 || all.length === 0) return;
    void fetchNextPage();
  }, [isLoading, isFetchingNextPage, hasNextPage, rows.length, all.length, fetchNextPage]);

  return {
    rows,
    isLoading,
    error: query.error,
    fetchNextPage: () => {
      void fetchNextPage();
    },
    hasNextPage: hasNextPage ?? false,
    isFetchingNextPage,
  };
}
