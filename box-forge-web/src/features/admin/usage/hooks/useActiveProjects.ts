import { useQuery } from "@tanstack/react-query";
import { listActiveProjects } from "../../../shared/project-context/api";

/**
 * 启用项目清单（GET /api/v1/projects，鉴权仅 get_current_user —— team_admin 可访问，
 * 不可用 system_admin-only 的 /admin/projects）。queryKey 复用 ["active-projects"]，
 * 与发现页 / 生成页 / 提示词库共享同一份长缓存（staleTime 30min）。
 */
export function useActiveProjects() {
  return useQuery({
    queryKey: ["active-projects"],
    queryFn: listActiveProjects,
    staleTime: 30 * 60 * 1000,
  });
}
