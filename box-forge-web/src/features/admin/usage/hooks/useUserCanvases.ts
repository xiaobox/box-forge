import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { fetchUserCanvases, isMemberOutOfScope } from "../api";
import { USER_CANVASES_KEY } from "../queryKeys";

/** 成员的画布列表（用户作品页「画布」页签）：偏移游标续传，换关键词时留住旧网格不闪。 */
export function useUserCanvases(userId: string, q: string) {
  return useInfiniteQuery({
    queryKey: USER_CANVASES_KEY(userId, q),
    queryFn: ({ pageParam }) => fetchUserCanvases(userId, { q: q || undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    retry: (count, error) => !isMemberOutOfScope(error) && count < 1,
  });
}
