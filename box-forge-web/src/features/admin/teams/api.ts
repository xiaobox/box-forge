import { ApiError, apiFetch, apiJson } from "../../../lib/api";
import type { BulkAddResult, TeamTree, UnassignedUser } from "./types";

// 204 No Content：apiJson 会无条件 res.json() 解析空 body 抛错，改走 apiFetch；
// apiFetch 不在非 2xx 时抛，所以这里手动对齐 apiJson 的 ApiError 语义。
async function apiNoContent(path: string, init: RequestInit): Promise<void> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
}

export function getTeamTree(): Promise<TeamTree> {
  return apiJson<TeamTree>("/api/v1/admin/teams");
}

export function createPrimary(name: string): Promise<{ id: string; name: string }> {
  return apiJson<{ id: string; name: string }>("/api/v1/admin/teams/primary", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function deletePrimary(id: string): Promise<void> {
  return apiNoContent(`/api/v1/admin/teams/primary/${id}`, { method: "DELETE" });
}

export function renamePrimary(id: string, name: string): Promise<{ id: string; name: string }> {
  return apiJson<{ id: string; name: string }>(`/api/v1/admin/teams/primary/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function createSecondary(
  primaryId: string,
  name: string,
): Promise<{ id: string; name: string }> {
  return apiJson<{ id: string; name: string }>("/api/v1/admin/teams/secondary", {
    method: "POST",
    body: JSON.stringify({ primary_team_id: primaryId, name }),
  });
}

export function deleteSecondary(id: string): Promise<void> {
  return apiNoContent(`/api/v1/admin/teams/secondary/${id}`, { method: "DELETE" });
}

export function renameSecondary(
  id: string,
  name: string,
): Promise<{ id: string; name: string; primary_team_id: string }> {
  return apiJson<{ id: string; name: string; primary_team_id: string }>(
    `/api/v1/admin/teams/secondary/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify({ name }),
    },
  );
}

export async function getUnassignedUsers(search?: string): Promise<UnassignedUser[]> {
  const p = new URLSearchParams();
  if (search) p.set("search", search);
  const qs = p.toString();
  const path = qs ? `/api/v1/admin/teams/unassigned-users?${qs}` : "/api/v1/admin/teams/unassigned-users";
  const r = await apiJson<{ items: UnassignedUser[] }>(path);
  return r.items;
}

export function bulkAddMembers(secondaryId: string, userIds: string[]): Promise<BulkAddResult> {
  return apiJson<BulkAddResult>(`/api/v1/admin/teams/secondary/${secondaryId}/members`, {
    method: "POST",
    body: JSON.stringify({ user_ids: userIds }),
  });
}

export function removeMember(userId: string): Promise<void> {
  return apiNoContent(`/api/v1/admin/teams/members/${userId}`, { method: "DELETE" });
}
