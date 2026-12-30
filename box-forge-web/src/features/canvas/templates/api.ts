import { ApiError, apiJson, apiRaw } from "../../../lib/api";
import type { AssetText } from "../../../lib/types";
import { userMessage } from "../../../lib/userMessage";
import { batchAssetPreviews } from "../api";
import type {
  CanvasAssetPreview,
  CanvasListItem,
  CanvasTemplateApplyResult,
  CanvasTemplateDetail,
  CanvasTemplateListPage,
  CanvasTemplateMeta,
  CanvasTemplateSaveBody,
  TemplatePublishBody,
  TemplatePublishPreview,
  TemplatePublishResult,
} from "../types";

const TEMPLATES = "/api/v1/canvas-templates";
const CANVASES = "/api/v1/canvases";

export type TemplateScope = "all" | "mine";

export interface ListTemplatesParams {
  scope: TemplateScope;
  q?: string;
  cursor?: string | null;
  limit?: number;
}

/** 发布时公开的素材有变化（409 publish_stale）：带回服务端重算的清单，弹窗换上它请作者再确认（spec §5.3）。 */
export class TemplatePublishStale extends Error {
  preview: TemplatePublishPreview;
  constructor(message: string, preview: TemplatePublishPreview) {
    super(message);
    this.name = "TemplatePublishStale";
    this.preview = preview;
  }
}

/** 更新原模版时原模版已删除或已不能维护（409 template_unavailable）：只能另存。 */
export class TemplateUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateUnavailable";
  }
}

/** 模版刚被别人改过（409 template_version_conflict）：发布要重开窗口、改名要刷新再试。 */
export class TemplateVersionConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateVersionConflict";
  }
}

/** 预览之后模版被更新（409 template_changed）：带最新详情，预览刷新、请用户再看一眼（spec §7.1）。 */
export class TemplateChanged extends Error {
  template: CanvasTemplateDetail;
  constructor(message: string, template: CanvasTemplateDetail) {
    super(message);
    this.name = "TemplateChanged";
    this.template = template;
  }
}

/** 画布上已经有内容（409 canvas_not_empty）：只能在空白画布上应用模版。 */
export class CanvasNotEmpty extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanvasNotEmpty";
  }
}

/** 画布正在运行（应用模版的 409 canvas_busy，第一个文件 D34）。 */
export class CanvasBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanvasBusyError";
  }
}

/** 示例素材没复制成功（发布接口的 503，第一个文件 D35）：暂时故障，稍后再试。 */
export class TemplateCopyFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateCopyFailed";
  }
}

/** 编辑器保存的整份内容过不了写入规则（422 template_invalid）：编辑器说「模版内容有问题，请检查后再保存」。 */
export class TemplateInvalid extends Error {
  rejected: { index: number; reason: string }[];
  constructor(message: string, rejected: { index: number; reason: string }[]) {
    super(message);
    this.name = "TemplateInvalid";
    this.rejected = rejected;
  }
}

/** 422 的对象形 detail `{code:"template_invalid", ...}`；名称不合法的 422 是字符串 detail，不在这里。 */
function invalidFrom(error: unknown): TemplateInvalid | null {
  if (!(error instanceof ApiError) || error.status !== 422 || typeof error.body !== "string") return null;
  try {
    const detail = (JSON.parse(error.body) as { detail?: unknown }).detail;
    if (!isObject(detail) || detail.code !== "template_invalid") return null;
    const rejected = Array.isArray(detail.rejected) ? (detail.rejected as { index: number; reason: string }[]) : [];
    const message = typeof detail.message === "string" && detail.message ? detail.message : "模版内容有问题，请检查后再保存";
    return new TemplateInvalid(message, rejected);
  } catch {
    return null;
  }
}

const FALLBACK: Readonly<Record<string, string>> = {
  publish_stale: "公开的素材有变化，请再确认一次",
  template_unavailable: "原模版已删除或你已不能维护它，可以另存为新模版",
  template_version_conflict: "这个模版刚被修改过，请刷新后再试",
  template_changed: "模版刚更新过，请再看一眼",
  canvas_not_empty: "画布上已经有内容，只能在空白画布上应用模版",
  canvas_busy: "画布正在运行，等这一批结束或先停止",
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** 409 的对象形 detail：`{code, message, ...}`；字符串 detail 或不是 409 返回 null。 */
function conflictDetail(error: unknown): Record<string, unknown> | null {
  if (!(error instanceof ApiError) || error.status !== 409 || typeof error.body !== "string") return null;
  try {
    const detail = (JSON.parse(error.body) as { detail?: unknown }).detail;
    return isObject(detail) && typeof detail.code === "string" ? detail : null;
  } catch {
    return null;
  }
}

/**
 * 把模版接口的 409 换成具名错误；发布接口的 503 换成 TemplateCopyFailed（发布复制示例素材，套用复制输入素材；
 * 其他接口的 503 沿用服务端的具体失败说明，原样抛）。其余原样抛（422 / 404 的 detail 是字符串，ApiError.message 就是给人看的话）。
 */
function templateError(error: unknown, copiesExamples: boolean): unknown {
  if (copiesExamples && error instanceof ApiError && error.status === 503) {
    return new TemplateCopyFailed(userMessage(error, "示例素材没复制成功，请稍后再试"));
  }
  const detail = conflictDetail(error);
  if (!detail) return error;
  const code = detail.code as string;
  const message = typeof detail.message === "string" && detail.message ? detail.message : (FALLBACK[code] ?? "");
  switch (code) {
    case "publish_stale":
      return isObject(detail.preview) ? new TemplatePublishStale(message, detail.preview as unknown as TemplatePublishPreview) : error;
    case "template_unavailable":
      return new TemplateUnavailable(message);
    case "template_version_conflict":
      return new TemplateVersionConflict(message);
    case "template_changed":
      return isObject(detail.template) ? new TemplateChanged(message, detail.template as unknown as CanvasTemplateDetail) : error;
    case "canvas_not_empty":
      return new CanvasNotEmpty(message);
    case "canvas_busy":
      return new CanvasBusyError(message);
    default:
      return error;
  }
}

async function call<T>(run: () => Promise<T>, { copiesExamples = false }: { copiesExamples?: boolean } = {}): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw templateError(error, copiesExamples);
  }
}

export function listTemplates(params: ListTemplatesParams): Promise<CanvasTemplateListPage> {
  const qs = new URLSearchParams({ scope: params.scope });
  if (params.q) qs.set("q", params.q);
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));
  return apiJson<CanvasTemplateListPage>(`${TEMPLATES}?${qs.toString()}`);
}

export function getTemplate(id: string): Promise<CanvasTemplateDetail> {
  return apiJson<CanvasTemplateDetail>(`${TEMPLATES}/${id}`);
}

/** 模版示例文件的预览（形状同画布素材预览，generation_id 恒空）。去重、分批与合并同画布素材预览。 */
export function getTemplateAssetPreviews(
  id: string,
  assetIds: readonly string[],
): Promise<{ items: CanvasAssetPreview[] }> {
  return batchAssetPreviews(assetIds, (batch) =>
    apiJson<{ items: CanvasAssetPreview[] }>(`${TEMPLATES}/${id}/asset-previews`, {
      method: "POST",
      body: JSON.stringify({ asset_ids: batch }),
    }),
  );
}

export function getTemplateAssetText(id: string, assetId: string): Promise<AssetText> {
  return apiJson<AssetText>(`${TEMPLATES}/${id}/assets/${assetId}/text`);
}

export function previewPublish(canvasId: string): Promise<TemplatePublishPreview> {
  return apiJson<TemplatePublishPreview>(`${CANVASES}/${canvasId}/template-publish/preview`, { method: "POST" });
}

export function publishTemplate(canvasId: string, body: TemplatePublishBody): Promise<TemplatePublishResult> {
  return call(
    () =>
      apiJson<TemplatePublishResult>(`${CANVASES}/${canvasId}/template-publish`, { method: "POST", body: JSON.stringify(body) }),
    { copiesExamples: true },
  );
}

export interface InstantiateBody {
  version: number;
  title?: string | null;
  project_id?: string | null;
}

export function instantiateTemplate(id: string, body: InstantiateBody): Promise<CanvasListItem> {
  return call(() => apiJson<CanvasListItem>(`${TEMPLATES}/${id}/instantiate`, { method: "POST", body: JSON.stringify(body) }));
}

export interface ApplyBody {
  template_id: string;
  version: number;
}

export function applyTemplate(canvasId: string, body: ApplyBody): Promise<CanvasTemplateApplyResult> {
  return call(() =>
    apiJson<CanvasTemplateApplyResult>(`${CANVASES}/${canvasId}/apply-template`, { method: "POST", body: JSON.stringify(body) }),
  );
}

export function renameTemplate(id: string, body: { title: string; version: number }): Promise<CanvasTemplateMeta> {
  return call(() => apiJson<CanvasTemplateMeta>(`${TEMPLATES}/${id}`, { method: "PATCH", body: JSON.stringify(body) }));
}

export async function deleteTemplate(id: string): Promise<void> {
  await apiRaw(`${TEMPLATES}/${id}`, { method: "DELETE" });
}

/** 模版编辑器保存（PUT，计划 C41）：409 版本不一致 → TemplateVersionConflict；422 规则不过 → TemplateInvalid。 */
export async function saveTemplate(id: string, body: CanvasTemplateSaveBody): Promise<CanvasTemplateDetail> {
  try {
    return await call(() =>
      apiJson<CanvasTemplateDetail>(`${TEMPLATES}/${id}`, { method: "PUT", body: JSON.stringify(body) }),
    );
  } catch (error) {
    throw invalidFrom(error) ?? error;
  }
}
