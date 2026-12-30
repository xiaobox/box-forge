import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { deleteFavorite, putFavorite } from "../api";
import { patchFavoriteCount } from "../lib/patchFavoriteCount";
import {
  COLLECTIONS_QUERY_KEY,
  FAVORITES_FEED_QUERY_KEY_PREFIX,
  FAVORITES_IDS_QUERY_KEY,
} from "../queryKeys";
import type { Collection } from "../types";

interface ToggleVars {
  assetId: string;
  currentlyFavorited: boolean;
}

function patchCollectionCount(qc: QueryClient, collectionId: string | undefined, delta: number): void {
  if (!collectionId) return;
  qc.setQueryData<Collection[] | undefined>(COLLECTIONS_QUERY_KEY, (old) =>
    old?.map((c) =>
      c.id === collectionId ? { ...c, item_count: Math.max(0, c.item_count + delta) } : c,
    ),
  );
}

/** 收藏/取消 toggle。乐观更新 ids 映射 + 跨 feed 补 count；错误回滚。 */
export function useToggleFavorite() {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: ({ assetId, currentlyFavorited }: ToggleVars) =>
      currentlyFavorited ? deleteFavorite(assetId) : putFavorite(assetId),
    onMutate: async ({ assetId, currentlyFavorited }: ToggleVars) => {
      // Snapshot + apply optimistic update synchronously before any await
      // so getQueryData reflects the change immediately after mutate() returns.
      const prevIds =
        qc.getQueryData<Map<string, string>>(FAVORITES_IDS_QUERY_KEY) ?? new Map<string, string>();
      const prevCollections = qc.getQueryData<Collection[]>(COLLECTIONS_QUERY_KEY);
      const nextIds = new Map(prevIds);
      const delta = currentlyFavorited ? -1 : 1;
      const collectionId = prevIds.get(assetId);
      // 乐观占位空收藏夹；onSettled 的 invalidate 会用真实 collection_id 校正。
      if (currentlyFavorited) nextIds.delete(assetId);
      else nextIds.set(assetId, "");
      qc.setQueryData(FAVORITES_IDS_QUERY_KEY, nextIds);
      patchFavoriteCount(qc, assetId, delta);
      if (currentlyFavorited) {
        patchCollectionCount(qc, collectionId, -1);
      }
      // Cancel any in-flight refetch after setting, so a background refetch
      // doesn't overwrite our optimistic value.
      await Promise.all([
        qc.cancelQueries({ queryKey: FAVORITES_IDS_QUERY_KEY }),
        qc.cancelQueries({ queryKey: COLLECTIONS_QUERY_KEY }),
      ]);
      return { prevIds, prevCollections, assetId, delta };
    },
    onSuccess: (data, vars) => {
      if (!vars.currentlyFavorited && data.collection_id) {
        patchCollectionCount(qc, data.collection_id, 1);
      }
    },
    onError: (_e, _vars, ctx) => {
      if (!ctx) return;
      qc.setQueryData(FAVORITES_IDS_QUERY_KEY, ctx.prevIds);
      if (ctx.prevCollections) {
        qc.setQueryData(COLLECTIONS_QUERY_KEY, ctx.prevCollections);
      }
      patchFavoriteCount(qc, ctx.assetId, -ctx.delta);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: FAVORITES_IDS_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: FAVORITES_FEED_QUERY_KEY_PREFIX });
      void qc.invalidateQueries({ queryKey: COLLECTIONS_QUERY_KEY });
    },
  });
  return {
    toggle: m.mutate,
    toggleAsync: m.mutateAsync,
    isPending: m.isPending,
  };
}
