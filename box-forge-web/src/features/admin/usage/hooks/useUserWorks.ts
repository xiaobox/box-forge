import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { fetchUserWorks, isMemberOutOfScope, type UserWorksFilters } from "../api";
import { USER_WORKS_KEY } from "../queryKeys";

/** keyset cursor：用后端响应里的 next_before / next_before_id 续传。 */
interface WorksCursor {
  before: string;
  before_id: string;
}

/**
 * 用户作品数据层：管理员看目标用户的 generation 维度作品（keyset 分页）。
 * mirror Library 的 useInfiniteQuery 范式 —— 切人 / 改筛选时旧 grid 留住避免闪屏。
 * 续传游标来自端点的 next_before / next_before_id（不进 query key，避免每页一个 key）。
 */
export function useUserWorks(userId: string, filters: UserWorksFilters = {}) {
  return useInfiniteQuery({
    queryKey: USER_WORKS_KEY(userId, filters),
    queryFn: ({ pageParam }) =>
      fetchUserWorks(userId, {
        ...filters,
        before: pageParam?.before,
        before_id: pageParam?.before_id,
      }),
    initialPageParam: undefined as WorksCursor | undefined,
    getNextPageParam: (lastPage) => {
      if (!lastPage.next_before || !lastPage.next_before_id) return undefined;
      return { before: lastPage.next_before, before_id: lastPage.next_before_id };
    },
    placeholderData: keepPreviousData,
    retry: (count, error) => !isMemberOutOfScope(error) && count < 1,
  });
}
