import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDiscoverFeed } from "../../discover/api";
import type { DiscoverItem } from "../../discover/types";
import { WALL_POOL_SIZE, hasWallStill } from "../wallLayout";

/** 与 useInspirationFeed 同款的 12 位 hex seed(各一行,不强抽共享 / YAGNI)。 */
function makeSeed(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

/** hero 媒体墙数据:mount 时固定一个随机 seed(不写 URL),取 discover feed 一页(≤40)。
 *  与下方灵感墙各自取各自的随机批 —— seed 不同,首页上下两面墙不撞同一批作品。
 *  只保留有预览链(card/thumb)的作品;墙是装饰层,缺静帧的作品直接不进墙。 */
export function useHeroWallAssets(): {
  items: DiscoverItem[];
  isLoading: boolean;
} {
  const [seed] = useState(makeSeed);
  const { data, isLoading } = useQuery({
    queryKey: ["home-hero-wall", seed],
    queryFn: () => fetchDiscoverFeed({ seed, limit: WALL_POOL_SIZE }),
    staleTime: 5 * 60 * 1000,
  });
  const items = useMemo(() => (data?.items ?? []).filter(hasWallStill), [data]);
  return { items, isLoading };
}
