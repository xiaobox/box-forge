import { apiJson } from "../../../lib/api";
import type {
  RoleUpdateInput,
  StatusUpdateInput,
  TeamChangeInput,
  UserAdminItem,
  UserListOut,
  UserRole,
} from "../../../lib/types";

export interface UserListQuery {
  q?: string;
  role?: UserRole | "all";
  team_id?: string | "all";
  limit?: number;
  offset?: number;
}

export function listUsers(query: UserListQuery = {}): Promise<UserListOut> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.role && query.role !== "all") params.set("role", query.role);
  if (query.team_id && query.team_id !== "all") params.set("team_id", query.team_id);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.offset !== undefined) params.set("offset", String(query.offset));
  const qs = params.toString();
  return apiJson<UserListOut>(`/api/v1/admin/users${qs ? `?${qs}` : ""}`);
}

export function updateUserRole(id: string, payload: RoleUpdateInput): Promise<UserAdminItem> {
  return apiJson<UserAdminItem>(`/api/v1/admin/users/${id}/role`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function changeUserTeam(id: string, payload: TeamChangeInput): Promise<UserAdminItem> {
  return apiJson<UserAdminItem>(`/api/v1/admin/users/${id}/team`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function updateUserStatus(
  id: string,
  payload: StatusUpdateInput,
): Promise<UserAdminItem> {
  return apiJson<UserAdminItem>(`/api/v1/admin/users/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
