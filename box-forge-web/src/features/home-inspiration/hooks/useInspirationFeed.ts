import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDiscoverFeed } from "../../discover/api";
import type { DiscoverItem } from "../../discover/types";
import { QUERY_KEYS } from "../../../lib/queryKeys";

// 一次取一个更大的池子(discover feed 上限 48),进页只 fetch 这一次;
// 灵感墙显示 24 张,其余作为本地轮换的备用批,轮换零增量流量。
const POOL_SIZE = 48;

/** 灵感墙 feed 缓存 prefix(item 嵌项目归属,项目改动后需失效;定义在 lib/queryKeys.ts 登记表)。 */
export const HOME_INSPIRATION_QUERY_KEY_PREFIX = QUERY_KEYS.homeInspiration.key;

/** 与 discover useDiscoverSeed 同款的 12 位 hex seed(各一行,不强抽共享 / YAGNI)。 */
function makeSeed(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

/** 首页灵感墙数据:mount 时固定一个随机 seed(不写 URL),取 discover feed 第一页池子(≤48)。
 *  每次进首页换一批;不分页、不无限滚——看全部去 /discover。轮换在前端本地从池子里翻。 */
export function useInspirationFeed(): {
  items: DiscoverItem[];
  isLoading: boolean;
} {
  const [seed] = useState(makeSeed);
  const { data, isLoading } = useQuery({
    queryKey: [...HOME_INSPIRATION_QUERY_KEY_PREFIX, seed],
    queryFn: () => fetchDiscoverFeed({ seed, limit: POOL_SIZE }),
    staleTime: 5 * 60 * 1000,
  });
  // useMemo 稳定引用:下游 InspirationWall 据此 useMemo 池子 + 预加载,避免每帧重算/重拉。
  const items = useMemo(() => data?.items.slice(0, POOL_SIZE) ?? [], [data]);
  return { items, isLoading };
}
