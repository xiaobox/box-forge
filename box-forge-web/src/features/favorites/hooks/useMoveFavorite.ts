import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { batchMoveFavorites, moveFavorite } from "../api";
import {
  COLLECTIONS_QUERY_KEY,
  FAVORITES_FEED_QUERY_KEY_PREFIX,
  FAVORITES_IDS_QUERY_KEY,
} from "../queryKeys";
import type { FavoriteItem } from "../types";

function applyMove(
  qc: ReturnType<typeof useQueryClient>,
  assetIds: string[],
  collectionId: string,
): void {
  const prev = qc.getQueryData<Map<string, string>>(FAVORITES_IDS_QUERY_KEY) ?? new Map();
  const previousCollectionByAsset = new Map(prev);
  const next = new Map(prev);
  for (const id of assetIds) if (next.has(id)) next.set(id, collectionId);
  qc.setQueryData(FAVORITES_IDS_QUERY_KEY, next);
  // 只从「源收藏夹筛选」feed 缓存里乐观抽走；全部收藏与目标夹缓存交给 invalidate 校准。
  for (const [key, old] of qc.getQueriesData({ queryKey: FAVORITES_FEED_QUERY_KEY_PREFIX })) {
    const filter = (key as readonly unknown[])[2] as { collectionId?: string } | undefined;
    const sourceCollectionId = filter?.collectionId;
    if (!sourceCollectionId) continue;
    const movedOutIds = new Set(
      assetIds.filter(
        (id) =>
          previousCollectionByAsset.get(id) === sourceCollectionId &&
          sourceCollectionId !== collectionId,
      ),
    );
    if (movedOutIds.size === 0) continue;
    if (!old || typeof old !== "object" || !("pages" in old)) continue;
    const inf = old as InfiniteData<{ items: FavoriteItem[] }>;
    qc.setQueryData(key, {
      ...inf,
      pages: inf.pages.map((p) => ({
        ...p,
        items: p.items.filter((it) => !movedOutIds.has(it.asset_id)),
      })),
    });
  }
}

type MoveCtx = {
  prevIds: Map<string, string>;
  prevFeeds: ReturnType<ReturnType<typeof useQueryClient>["getQueriesData"]>;
};

/** onMutate 前快照 ids map + 所有源夹 feed 缓存,供 onError 对称回滚。 */
function snapshot(qc: ReturnType<typeof useQueryClient>): MoveCtx {
  return {
    prevIds: qc.getQueryData<Map<string, string>>(FAVORITES_IDS_QUERY_KEY) ?? new Map(),
    prevFeeds: qc.getQueriesData({ queryKey: FAVORITES_FEED_QUERY_KEY_PREFIX }),
  };
}

function rollback(qc: ReturnType<typeof useQueryClient>, ctx: MoveCtx): void {
  qc.setQueryData(FAVORITES_IDS_QUERY_KEY, ctx.prevIds);
  for (const [key, data] of ctx.prevFeeds) qc.setQueryData(key, data);
}

export function useMoveFavorite() {
  const qc = useQueryClient();
  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: FAVORITES_IDS_QUERY_KEY });
    void qc.invalidateQueries({ queryKey: FAVORITES_FEED_QUERY_KEY_PREFIX });
    void qc.invalidateQueries({ queryKey: COLLECTIONS_QUERY_KEY });
  };
  const single = useMutation({
    mutationFn: ({ assetId, collectionId }: { assetId: string; collectionId: string }) =>
      moveFavorite(assetId, collectionId),
    onMutate: ({ assetId, collectionId }) => {
      const ctx = snapshot(qc);
      applyMove(qc, [assetId], collectionId);
      return ctx;
    },
    onError: (_e, _v, ctx) => {
      if (ctx) rollback(qc, ctx);
    },
    onSettled: invalidateAll,
  });
  const batch = useMutation({
    mutationFn: ({ assetIds, collectionId }: { assetIds: string[]; collectionId: string }) =>
      batchMoveFavorites(assetIds, collectionId),
    onMutate: ({ assetIds, collectionId }) => {
      const ctx = snapshot(qc);
      applyMove(qc, assetIds, collectionId);
      return ctx;
    },
    onError: (_e, _v, ctx) => {
      if (ctx) rollback(qc, ctx);
    },
    onSettled: invalidateAll,
  });
  return {
    move: single.mutate,
    moveBatch: batch.mutate,
    isPending: single.isPending || batch.isPending,
  };
}
