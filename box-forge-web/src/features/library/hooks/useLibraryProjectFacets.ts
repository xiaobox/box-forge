import { useQuery } from "@tanstack/react-query";
import { listProjectFacets } from "../api";
import { LIBRARY_PROJECT_FACETS_QUERY_KEY } from "../queryKeys";

/** 当前用户「有作品的项目」—— Library 项目筛选 chip 的选项来源。 */
export function useLibraryProjectFacets() {
  return useQuery({
    queryKey: LIBRARY_PROJECT_FACETS_QUERY_KEY,
    queryFn: listProjectFacets,
    staleTime: 5 * 60_000,
  });
}
