import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchDiscoverFacets, type DiscoverFilterOptions } from "../api";
import { DISCOVER_FACETS_QUERY_KEY } from "../queryKeys";

export interface UseDiscoverFacetsOptions {
  /** 页面不在前台 / 不需要推荐词时关掉请求。 */
  enabled?: boolean;
}

/**
 * 发现页「顺藤摸瓜」—— 独立于 feed 的请求（GET /discover/facets,筛选参数与 feed 同一套）。
 * 生产实测 facets 在 feed 首页同步计算要 ~1.2s,把作品 JSON 挡在后面;拆出来后作品先回、
 * chip 后到。keepPreviousData:切筛选时旧 chip 留住,新结果到达再替换,行不闪空。
 */
export function useDiscoverFacets(
  filters: DiscoverFilterOptions,
  { enabled = true }: UseDiscoverFacetsOptions = {},
) {
  const modelIds = filters.modelIds?.join(",") ?? "";
  const teamIds = filters.teamIds?.join(",") ?? "";
  const secondaryTeamIds = filters.secondaryTeamIds?.join(",") ?? "";
  const projectIds = filters.projectIds?.join(",") ?? "";
  const tags = filters.tags?.join(",") ?? "";
  return useQuery({
    queryKey: [
      ...DISCOVER_FACETS_QUERY_KEY,
      {
        seed: filters.seed,
        kind: filters.kind ?? "all",
        modelIds,
        teamIds,
        secondaryTeamIds,
        projectIds,
        tags,
        q: filters.q ?? "",
      },
    ],
    queryFn: () => fetchDiscoverFacets(filters),
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
    enabled,
  });
}
