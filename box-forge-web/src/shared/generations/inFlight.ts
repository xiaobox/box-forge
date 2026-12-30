import { useQuery, type InfiniteData, type Query, type QueryClient } from "@tanstack/react-query";
import { listGenerations } from "../../features/text-to-image/api";
import { QUERY_KEYS } from "../../lib/queryKeys";
import type { Generation } from "../../lib/types";
import { isGenerationInFlight } from "./routes";

/**
 * 有 in-flight 行(queued/running)时 5s 跟进；空闲不轮询 —— SSE 通知流的
 * generation_completed 事件会精确失效 ["generations"] 前缀，
 * 完成时刻由那条链路唤醒 refetch，不需要靠轮询兜底发现。
 */
export function inFlightRefetchInterval(rows: Generation[]): number | false {
  return rows.some(isGenerationInFlight) ? 5_000 : false;
}

/** 当前用户的在途任务。顶栏火焰与生成页空画布的续接横幅共用这一份缓存。 */
export function useInFlightGenerations() {
  return useQuery({
    queryKey: QUERY_KEYS.inFlightGenerations.key,
    queryFn: () => listGenerations({ limit: 10, status: ["queued", "running"] }),
    refetchInterval: (query) => inFlightRefetchInterval(query.state.data ?? []),
    staleTime: 15_000,
  });
}

/**
 * 提交成功那一刻把新任务写进在途缓存。这份缓存此前只在完成事件失效时才重拉，
 * 空闲不轮询、全局又关了 refetchOnWindowFocus——用户自己提交的任务在跑的整段时间里
 * 顶栏火焰都不会亮，「可切走，任务不会丢」没人看得到。写入后 refetchInterval
 * 看到在途行即转 5s 跟进，后续以服务端为准。
 */
export function registerInFlightGeneration(
  queryClient: QueryClient,
  generation: Generation,
): void {
  queryClient.setQueryData<Generation[]>(QUERY_KEYS.inFlightGenerations.key, (prev = []) => [
    generation,
    ...prev.filter((g) => g.id !== generation.id),
  ]);
}

/** 在途任务的粗粒度已用时（12s / 3m / 1h 05m）。 */
export function formatElapsedSince(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** 并发软上限（spec 2026-08-27-generation-feed §4）。后端 settings.max_in_flight_generations_per_user 是真值，
 *  这里只是提前锁 CTA；漂移时用户撞 409 看到同一句「工坊满负荷」。 */
export const MAX_IN_FLIGHT_GENERATIONS = 3;

export interface InFlightCapacity {
  count: number;
  limit: number;
  atCapacity: boolean;
}

/** 当前用户全 kind 在途数与上限（与顶栏火焰同口径）。 */
export function useInFlightCapacity(): InFlightCapacity {
  const { data } = useInFlightGenerations();
  const count = (data ?? []).filter(isGenerationInFlight).length;
  return { count, limit: MAX_IN_FLIGHT_GENERATIONS, atCapacity: count >= MAX_IN_FLIGHT_GENERATIONS };
}

/** feed query 的第三段 key 是 `{ kinds }`；缺省（或未声明 kinds）视为全 kind 都收。 */
function feedQueryMatchesKind(query: Query, kind: string): boolean {
  const opts = query.queryKey[2] as { kinds?: string[] } | undefined;
  return !opts?.kinds || opts.kinds.includes(kind);
}

/**
 * 提交成功后把新行插进匹配 kind 的作品流首页最前（去重）。只更新已存在的缓存；
 * 从未拉取过的作品流交给它自己首拉（服务端已含新行）。
 */
export function prependToFeed(queryClient: QueryClient, generation: Generation): void {
  // 提交那一刻很可能正有一次 feed refetch 在飞（5 分钟兜底轮询 / 通知流失效 / 挂载首拉）。
  // 它的响应快照拍在新行落库之前，回来会整页覆盖掉刚 prepend 的行，用户看着自己刚提交的
  // 任务从列表里消失。先取消在飞请求再写缓存；cancelQueries 返回 promise，这里 fire-and-forget
  // 保持本函数的同步签名（取消是同步发出的，后面的 setQueriesData 不必等它 settle）。
  //
  // 但只取消**已经有数据**的同 kind 查询——若这是作品流的首拉（冷加载：用户打开 /t2v 后
  // 立刻提交），取消会让 query 停在 status:"pending" / data:undefined，下面的 setQueriesData
  // 因为没有 prev 而写不进新行，首拉真正回来时又整页覆盖，用户刚提交的任务直接从列表里
  // 消失（isLoading 提前转 false，GenerationFeed 判空渲染空态）。没数据的首拉放着让它自己
  // 落地即可：它的响应本就该含刚落库的新行。
  void queryClient.cancelQueries({
    queryKey: QUERY_KEYS.generationFeed.key,
    predicate: (query) => query.state.data !== undefined && feedQueryMatchesKind(query, generation.kind),
  });
  queryClient.setQueriesData<InfiniteData<Generation[]>>(
    {
      queryKey: QUERY_KEYS.generationFeed.key,
      predicate: (query) => feedQueryMatchesKind(query, generation.kind),
    },
    (prev) => {
      if (!prev) return prev;
      const [first = [], ...rest] = prev.pages;
      const deduped = first.filter((g) => g.id !== generation.id);
      return { ...prev, pages: [[generation, ...deduped], ...rest] };
    },
  );
}
