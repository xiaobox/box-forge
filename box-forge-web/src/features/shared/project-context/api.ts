import { apiJson } from "../../../lib/api";
import type { ActiveProject, Generation } from "../../../lib/types";

export function listActiveProjects(): Promise<ActiveProject[]> {
  return apiJson<ActiveProject[]>("/api/v1/projects");
}

/** 把一次锻造（generation）改归到另一个项目；级联其全部 output assets。
 *  owner 可改自己作品，越权后端返 404。 */
export function correctGenerationProject(
  generationId: string,
  projectId: string,
): Promise<Generation> {
  return apiJson<Generation>(`/api/v1/generations/${generationId}/project`, {
    method: "PATCH",
    body: JSON.stringify({ project_id: projectId }),
  });
}
