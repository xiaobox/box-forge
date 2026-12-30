/** 使用统计 + 用户作品页 query keys。 */

import type { UsageDimension } from "./types";
import type { UserWorksFilters } from "./api";
import { QUERY_KEYS } from "../../../lib/queryKeys";

/** 全局 prefix，覆盖统计 + 作品两类缓存（嵌项目归属，定义在 lib/queryKeys.ts 登记表）。 */
export const USAGE_QUERY_KEY_PREFIX = QUERY_KEYS.adminUsage.key;

/** 使用统计：随 dimension 变 → 切维度重新请求。 */
export function USAGE_STATS_KEY(dimension: UsageDimension) {
  return [...USAGE_QUERY_KEY_PREFIX, "stats", dimension] as const;
}

/** 用户作品：随 userId + 筛选条件变 → 切人 / 改筛选重新请求（keyset 续传不进 key）。 */
export function USER_WORKS_KEY(userId: string, filters: UserWorksFilters = {}) {
  return [
    ...USAGE_QUERY_KEY_PREFIX,
    "user-works",
    userId,
    {
      kind: filters.kind,
      project_id: filters.project_id,
      since: filters.since,
    },
  ] as const;
}

/** 成员画布列表：挂在使用统计前缀下（已登记 projectScoped，项目改动一起失效）。 */
export function USER_CANVASES_KEY(userId: string, q: string) {
  return [...USAGE_QUERY_KEY_PREFIX, "user-canvases", userId, q] as const;
}

/** 范围内成员（切换器搜索词进键）。 */
export function USAGE_MEMBERS_KEY(q: string) {
  return [...USAGE_QUERY_KEY_PREFIX, "members", q] as const;
}
