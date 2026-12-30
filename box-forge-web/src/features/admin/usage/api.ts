/**
 * 使用统计 + 用户作品页 fetchers —— 复用 lib/api.ts 的 apiJson（带鉴权头 + 401 清栈）。
 * 端点真源：box-forge-api/app/api/v1/admin/usage.py。
 */

import { ApiError, apiJson } from "../../../lib/api";
import type { GenerationKind } from "../../../lib/types";
import type { CanvasListPage } from "../../canvas/types";
import type { UsageDimension, UsageMember, UsageStats, UserWorks } from "./types";

/**
 * 成员作品 / 画布列表 404：找不到这位成员，或他已不在查看者的管理范围内（调组后，审计 B-L6）；重试也一样。
 * 作品页两个页签同口径照实说明、不重试。
 */
export function isMemberOutOfScope(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** GET /api/v1/admin/usage/stats?dimension=...（范围由后端守卫按角色裁剪）。 */
export function fetchUsageStats(dimension: UsageDimension): Promise<UsageStats> {
  const params = new URLSearchParams({ dimension });
  return apiJson<UsageStats>(`/api/v1/admin/usage/stats?${params.toString()}`);
}

/** 用户作品筛选 —— mirror 后端 user_works 路由 query 参数。 */
export interface UserWorksFilters {
  /** kind 过滤；多值 OR（可重复传）。空 / undefined = 全部。 */
  kind?: GenerationKind[];
  /** 项目过滤；多值 OR（可重复传）。空 / undefined = 全部。 */
  project_id?: string[];
  /** date 下界：仅返 created_at >= since（ISO 字符串）。 */
  since?: string;
  /** keyset 翻页：仅返 created_at < before（ISO 字符串）。 */
  before?: string;
  /** 与 before 联用的 tiebreaker：(created_at, id) 二元 keyset。 */
  before_id?: string;
  /** 每页大小，默认 30，1..100。 */
  limit?: number;
}

/** GET /api/v1/admin/usage/users/{userId}/works?...（越权 / 不存在均 404）。 */
export function fetchUserWorks(
  userId: string,
  filters: UserWorksFilters = {},
): Promise<UserWorks> {
  const params = new URLSearchParams();
  for (const k of filters.kind ?? []) params.append("kind", k);
  for (const p of filters.project_id ?? []) params.append("project_id", p);
  if (filters.since) params.set("since", filters.since);
  if (filters.before) params.set("before", filters.before);
  if (filters.before_id) params.set("before_id", filters.before_id);
  params.set("limit", String(filters.limit ?? 30));
  return apiJson<UserWorks>(
    `/api/v1/admin/usage/users/${userId}/works?${params.toString()}`,
  );
}

/** 成员画布列表（用户作品页「画布」页签，计划 C43）：越权与不存在都 404。 */
export interface UserCanvasesParams {
  q?: string;
  cursor?: string | null;
  limit?: number;
}

export function fetchUserCanvases(userId: string, params: UserCanvasesParams = {}): Promise<CanvasListPage> {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.cursor) qs.set("cursor", params.cursor);
  qs.set("limit", String(params.limit ?? 24));
  return apiJson<CanvasListPage>(`/api/v1/admin/users/${userId}/canvases?${qs.toString()}`);
}

/** 范围内成员（含零产出，按名字搜，最多 50 条；团队管理员只有在职，系统管理员含已停用；推翻 F8 ADR-7）。 */
export function fetchUsageMembers(q: string): Promise<{ items: UsageMember[] }> {
  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  const suffix = qs.toString();
  return apiJson<{ items: UsageMember[] }>(`/api/v1/admin/usage/members${suffix ? `?${suffix}` : ""}`);
}
