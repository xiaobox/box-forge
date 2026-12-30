import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchDiscoverKeywords } from "../api";
import { DISCOVER_KEYWORDS_QUERY_KEY } from "../queryKeys";

/**
 * 发现页关键词联想 —— 按当前输入的 q 拉取候选(q 为空时后端返回热门词)。
 * keepPreviousData:输入过程中不让候选列表闪空,直到新结果到达再替换。
 */
export function useDiscoverKeywords(q: string) {
  return useQuery({
    queryKey: [...DISCOVER_KEYWORDS_QUERY_KEY, q],
    queryFn: () => fetchDiscoverKeywords(q),
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
