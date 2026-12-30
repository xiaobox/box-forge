import { apiFetch, apiJson, apiRaw, ApiError } from "../../../lib/api";
import type {
  Project,
  ProjectCreate,
  ProjectIconUpload,
  ProjectUpdate,
} from "../../../lib/types";

export interface ProjectListQuery {
  search?: string;
  status?: "all" | "active" | "disabled";
}

export function listProjects(query: ProjectListQuery = {}): Promise<Project[]> {
  const params = new URLSearchParams();
  if (query.search) params.set("search", query.search);
  if (query.status && query.status !== "all") params.set("status", query.status);
  const qs = params.toString();
  return apiJson<Project[]>(`/api/v1/admin/projects${qs ? `?${qs}` : ""}`);
}

export function createProject(payload: ProjectCreate): Promise<Project> {
  return apiJson<Project>("/api/v1/admin/projects", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateProject(id: string, payload: ProjectUpdate): Promise<Project> {
  return apiJson<Project>(`/api/v1/admin/projects/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteProject(id: string): Promise<void> {
  const res = await apiFetch(`/api/v1/admin/projects/${id}`, { method: "DELETE" });
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
}

export async function uploadProjectIcon(file: File): Promise<ProjectIconUpload> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiRaw("/api/v1/admin/projects/icon", { method: "POST", body: form });
  return (await res.json()) as ProjectIconUpload;
}
