import { useQuery } from "@tanstack/react-query";
import { apiJson } from "../../lib/api";
import type { AdminStats } from "../../lib/types";

export const ADMIN_STATS_QUERY_KEY = ["admin", "stats"] as const;

function fetchAdminStats(): Promise<AdminStats> {
  return apiJson<AdminStats>("/api/v1/admin/stats");
}

/**
 * 管理中心顶栏概览 chips 数据。仅 system_admin 端点（team_admin 会 403），
 * 故调用方需在 role === "system_admin" 时才挂载本 hook。
 */
export function useAdminStats(enabled: boolean) {
  return useQuery({
    queryKey: ADMIN_STATS_QUERY_KEY,
    queryFn: fetchAdminStats,
    enabled,
    staleTime: 30_000,
  });
}
