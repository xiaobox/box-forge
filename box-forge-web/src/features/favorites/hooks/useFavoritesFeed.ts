import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchFavoritesFeed } from "../api";
import { FAVORITES_FEED_QUERY_KEY_PREFIX } from "../queryKeys";
import type { DiscoverKind } from "../../discover/hooks/useDiscoverFilters";

/**
 * 收藏页瀑布流分页(keyset cursor)。
 * kind="all" 时不传 kind 让后端返全部；collectionId 缺省时返「全部收藏」。
 */
export function useFavoritesFeed(kind: DiscoverKind, collectionId?: string) {
  const apiKind = kind === "all" ? undefined : kind;
  return useInfiniteQuery({
    queryKey: [...FAVORITES_FEED_QUERY_KEY_PREFIX, { kind, collectionId }],
    queryFn: ({ pageParam }) =>
      fetchFavoritesFeed({ kind: apiKind, collectionId, limit: 30, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}
