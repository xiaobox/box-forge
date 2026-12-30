import { ApiError, apiFetch, apiJson } from "../../lib/api";
import type {
  ActiveProject,
  PromptTemplate,
  PromptTemplateCreateInput,
  PromptTemplateUpdateInput,
  TemplateScope,
} from "../../lib/types";

// DELETE 返 204 No Content：apiJson 会无条件 res.json() 解析空 body 抛错，改走 apiFetch；
// apiFetch 不在非 2xx 时抛，所以这里手动对齐 apiJson 的 ApiError 语义。
async function apiNoContent(path: string, init: RequestInit): Promise<void> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
}

export function listTemplates(scope: TemplateScope): Promise<PromptTemplate[]> {
  return apiJson<PromptTemplate[]>(`/api/v1/prompt_templates?scope=${scope}`);
}

export function createTemplate(input: PromptTemplateCreateInput): Promise<PromptTemplate> {
  return apiJson<PromptTemplate>("/api/v1/prompt_templates", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateTemplate(
  id: string,
  input: PromptTemplateUpdateInput,
): Promise<PromptTemplate> {
  return apiJson<PromptTemplate>(`/api/v1/prompt_templates/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteTemplate(id: string): Promise<void> {
  return apiNoContent(`/api/v1/prompt_templates/${id}`, { method: "DELETE" });
}

export function listActiveProjects(): Promise<ActiveProject[]> {
  return apiJson<ActiveProject[]>("/api/v1/projects");
}
