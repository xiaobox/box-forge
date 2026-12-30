import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { deleteAsset } from "../api";
import type { Generation } from "../api";
import {
  GENERATIONS_QUERY_KEY_PREFIX,
  GENERATION_DETAIL_QUERY_KEY_PREFIX,
} from "../queryKeys";

/** 删除同步要覆盖的全部 cache 前缀：列表族 ["generations",*] + 单数详情 ["generation", id]。
 *  生成页作品流（FeedInFlightTile 终态原位替换 / HistoryByDay 的 ?g= 钉顶）只读详情缓存，
 *  漏掉它会导致从生成页详情弹层删除后卡片仍渲染已软删 asset。 */
const DELETE_SYNC_PREFIXES = [
  GENERATIONS_QUERY_KEY_PREFIX,
  GENERATION_DETAIL_QUERY_KEY_PREFIX,
] as const;

function isGeneration(v: unknown): v is Generation {
  return typeof v === "object" && v !== null && "output_asset_ids" in v;
}

function stripAsset(g: Generation, assetId: string): Generation {
  return g.output_asset_ids.includes(assetId)
    ? { ...g, output_asset_ids: g.output_asset_ids.filter((a) => a !== assetId) }
    : g;
}

/** 在三种 cache shape 上都能跑：plain Generation[]（HomePage strip）+
 *  InfiniteData<Generation[]>（Library / Modal 分页）+ 单个 Generation（["generation", id] 详情缓存）。 */
function applyAcrossShapes(old: unknown, assetId: string): unknown {
  if (!old) return old;
  if (Array.isArray(old)) {
    return (old as Generation[]).map((g) => stripAsset(g, assetId));
  }
  if (typeof old === "object" && old !== null && "pages" in old) {
    const inf = old as InfiniteData<Generation[]>;
    return {
      ...inf,
      pages: inf.pages.map((p) => p.map((g) => stripAsset(g, assetId))),
    };
  }
  if (isGeneration(old)) {
    return stripAsset(old, assetId);
  }
  return old;
}

/**
 * 单图删除：从 [generations, *] 前缀下所有 cache 里把这个 assetId 摘掉。
 * generation 行本身保留（即使 outputs 全空），方便追溯，也避免和 SSE
 * `asset_deleted` 事件的同步逻辑产生分叉。
 */
export function useDeleteAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteAsset,
    onMutate: async (assetId: string) => {
      // 保存所有受影响 query 的快照用于回滚（覆盖列表族 + 单数详情两个前缀）
      const snapshot = [];
      for (const prefix of DELETE_SYNC_PREFIXES) {
        await queryClient.cancelQueries({ queryKey: prefix });
        snapshot.push(...queryClient.getQueriesData({ queryKey: prefix }));
        queryClient.setQueriesData({ queryKey: prefix }, (old: unknown) =>
          applyAcrossShapes(old, assetId),
        );
      }
      return { snapshot };
    },
    onError: (_err, _id, ctx) => {
      if (!ctx?.snapshot) return;
      for (const [key, data] of ctx.snapshot) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => {
      for (const prefix of DELETE_SYNC_PREFIXES) {
        queryClient.invalidateQueries({ queryKey: prefix });
      }
    },
  });
}
