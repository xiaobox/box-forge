/**
 * 使用统计明细表的前端排序 —— 数据是 stats 端点一次性全量返回的，
 * 排序纯客户端做；sort=null 表示默认顺序（月→周→日→总 DESC，按屏上的口径取数）。
 */

import type { UsageMetric, UsageRow } from "./types";

/** 可排序的数字列：今日 / 本周 / 本月 / 累计。 */
export type UsageSortKey = "day" | "week" | "month" | "total";

export type UsageSortDirection = "desc" | "asc";

export interface UsageSort {
  key: UsageSortKey;
  direction: UsageSortDirection;
}

/** 表头点击的三态循环：默认 → 降序 → 升序 → 默认；换列直接从降序起。 */
export function nextUsageSort(
  current: UsageSort | null,
  key: UsageSortKey,
): UsageSort | null {
  if (!current || current.key !== key) return { key, direction: "desc" };
  if (current.direction === "desc") return { key, direction: "asc" };
  return null;
}

/** 默认顺序的比较键：近期活跃度优先，与后端 `_sort_rows` 同一套规则。 */
const DEFAULT_ORDER: UsageSortKey[] = ["month", "week", "day", "total"];

/**
 * 按口径解析实际字段（作品口径走 asset_ 前缀列），稳定排序且不改原数组。
 * 后端返回的顺序固定按任务数排，默认顺序也要在这里按屏上的口径重排，
 * 否则作品口径下的排名和屏上的数字对不上。
 */
export function sortUsageRows(
  rows: UsageRow[],
  metric: UsageMetric,
  sort: UsageSort | null,
): UsageRow[] {
  const field = (key: UsageSortKey) => (metric === "task" ? key : (`asset_${key}` as const));
  if (!sort) {
    return [...rows].sort((a, b) => {
      for (const key of DEFAULT_ORDER) {
        const diff = b[field(key)] - a[field(key)];
        if (diff !== 0) return diff;
      }
      return 0;
    });
  }
  const sortField = field(sort.key);
  const sign = sort.direction === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => sign * (a[sortField] - b[sortField]));
}
