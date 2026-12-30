import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchUsageMembers } from "../api";
import { USAGE_MEMBERS_KEY } from "../queryKeys";

/** 范围内成员（含零产出，按名字搜、最多 50 条；团队管理员只有在职，系统管理员含已停用；计划 D47）。 */
export function useUsageMembers(q: string) {
  return useQuery({
    queryKey: USAGE_MEMBERS_KEY(q),
    queryFn: () => fetchUsageMembers(q),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}
