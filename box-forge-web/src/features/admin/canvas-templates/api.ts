/** 管理中心「画布模版」列表（计划 C42）。维护操作复用 features/canvas/templates/api.ts。 */

import { apiJson } from "../../../lib/api";
import type { AdminCanvasTemplatePage, AdminTemplateScope } from "./types";

export interface AdminTemplatesParams {
  scope: AdminTemplateScope;
  q?: string;
  owner_q?: string;
  cursor?: string | null;
  limit?: number;
}

export function listAdminTemplates(params: AdminTemplatesParams): Promise<AdminCanvasTemplatePage> {
  const qs = new URLSearchParams({ scope: params.scope });
  if (params.q) qs.set("q", params.q);
  if (params.owner_q) qs.set("owner_q", params.owner_q);
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));
  return apiJson<AdminCanvasTemplatePage>(`/api/v1/admin/canvas-templates?${qs.toString()}`);
}
