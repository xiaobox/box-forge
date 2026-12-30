import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { batchDeleteAssets } from "../api";
import type { Generation } from "../api";
import { GENERATIONS_QUERY_KEY_PREFIX } from "../queryKeys";

function stripAssets(g: Generation, idSet: Set<string>): Generation {
  if (!g.output_asset_ids.some((a) => idSet.has(a))) return g;
  return { ...g, output_asset_ids: g.output_asset_ids.filter((a) => !idSet.has(a)) };
}

/** 同 useDeleteAsset 的双形态(plain array 与 InfiniteData)cache 处理,但一次抽 N 个 id。 */
function applyAcrossShapes(old: unknown, idSet: Set<string>): unknown {
  if (!old) return old;
  if (Array.isArray(old)) {
    return (old as Generation[]).map((g) => stripAssets(g, idSet));
  }
  if (typeof old === "object" && old !== null && "pages" in old) {
    const inf = old as InfiniteData<Generation[]>;
    return {
      ...inf,
      pages: inf.pages.map((p) => p.map((g) => stripAssets(g, idSet))),
    };
  }
  return old;
}

/**
 * 批量删除 N 个 asset。Optimistic 抽掉 cache,失败整批回滚。
 * 与 useDeleteAsset 共享 cache-strip 模式,但单 mutation 处理 N 个 → 一次 RTT。
 */
export function useBatchDeleteAssets() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: batchDeleteAssets,
    onMutate: async (assetIds: string[]) => {
      await queryClient.cancelQueries({ queryKey: GENERATIONS_QUERY_KEY_PREFIX });
      const snapshot = queryClient.getQueriesData({
        queryKey: GENERATIONS_QUERY_KEY_PREFIX,
      });
      const idSet = new Set(assetIds);
      queryClient.setQueriesData(
        { queryKey: GENERATIONS_QUERY_KEY_PREFIX },
        (old: unknown) => applyAcrossShapes(old, idSet),
      );
      return { snapshot };
    },
    onError: (_err, _ids, ctx) => {
      if (!ctx?.snapshot) return;
      for (const [key, data] of ctx.snapshot) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: GENERATIONS_QUERY_KEY_PREFIX });
    },
  });
}
