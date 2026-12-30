import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchUsageStats } from "../api";
import { USAGE_STATS_KEY } from "../queryKeys";
import type { UsageDimension } from "../types";

/**
 * 使用统计数据层：按维度请求 summary + 明细行。
 * 管理统计非高频看板 —— staleTime 60s 足够，不上 SSE / 轮询（spec §1 YAGNI）。
 * 行内已含四时间窗计数，前端切时间窗只是改排序键，不重新请求。
 * 切维度时 keepPreviousData 留住上一维度数据，避免退回固定高度骨架造成布局抖动
 * （mirror 同 feature useUserWorks 的范式）。
 */
export function useUsageStats(dimension: UsageDimension) {
  return useQuery({
    queryKey: USAGE_STATS_KEY(dimension),
    queryFn: () => fetchUsageStats(dimension),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}
