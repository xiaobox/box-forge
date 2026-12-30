import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { DISCOVER_QUERY_KEY_PREFIX } from "../../discover/queryKeys";
import { GENERATIONS_QUERY_KEY_PREFIX } from "../../library/queryKeys";
import { FAVORITES_FEED_QUERY_KEY_PREFIX } from "../queryKeys";

interface Countable {
  asset_id: string;
  favorite_count?: number;
}

function bump(c: Countable, id: string, delta: number): Countable {
  if (c.asset_id !== id) return c;
  return { ...c, favorite_count: Math.max(0, (c.favorite_count ?? 0) + delta) };
}

/** discover / favorites feed 形态：InfiniteData<{ items: Countable[] }>。 */
function patchItemsShape(old: unknown, id: string, delta: number): unknown {
  if (!old || typeof old !== "object" || !("pages" in old)) return old;
  const inf = old as InfiniteData<{ items: Countable[] }>;
  return {
    ...inf,
    pages: inf.pages.map((p) => ({ ...p, items: p.items.map((it) => bump(it, id, delta)) })),
  };
}

/** library 形态：Generation[] 或 InfiniteData<Generation[]>，count 在 output_assets[]。 */
function patchGenerationShape(old: unknown, id: string, delta: number): unknown {
  const patchGen = (g: { output_assets?: Countable[] }) =>
    g.output_assets
      ? { ...g, output_assets: g.output_assets.map((a) => bump(a, id, delta)) }
      : g;
  if (Array.isArray(old)) return (old as Array<{ output_assets?: Countable[] }>).map(patchGen);
  if (old && typeof old === "object" && "pages" in old) {
    const inf = old as InfiniteData<Array<{ output_assets?: Countable[] }>>;
    return { ...inf, pages: inf.pages.map((p) => p.map(patchGen)) };
  }
  return old;
}

/** 跨 discover / favorites / library 缓存乐观补被收藏次数 ±1。 */
export function patchFavoriteCount(qc: QueryClient, assetId: string, delta: number): void {
  qc.setQueriesData({ queryKey: DISCOVER_QUERY_KEY_PREFIX }, (o) =>
    patchItemsShape(o, assetId, delta),
  );
  qc.setQueriesData({ queryKey: FAVORITES_FEED_QUERY_KEY_PREFIX }, (o) =>
    patchItemsShape(o, assetId, delta),
  );
  qc.setQueriesData({ queryKey: GENERATIONS_QUERY_KEY_PREFIX }, (o) =>
    patchGenerationShape(o, assetId, delta),
  );
}
