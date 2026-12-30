import { ApiError, apiJson, apiRaw } from "../../lib/api";
import type {
  CanvasAssetPreview,
  CanvasDoc,
  CanvasLibraryPage,
  CanvasListItem,
  CanvasListPage,
  CanvasModelCatalog,
  CanvasOpsBody,
  CanvasOpsResult,
  CanvasProblem,
  CanvasRun,
  CanvasRunPreview,
  CanvasState,
  LibraryTab,
  NodeRunLocation,
} from "./types";

const BASE = "/api/v1/canvases";

export interface ListCanvasesParams {
  q?: string;
  cursor?: string;
  limit?: number;
  includeThumbnail?: boolean;
}

export function listCanvases(params: ListCanvasesParams): Promise<CanvasListPage> {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.includeThumbnail) qs.set("include_thumbnail", "true");
  return apiJson<CanvasListPage>(`${BASE}?${qs.toString()}`);
}

export function createCanvas(body: { title?: string; project_id?: string | null }): Promise<CanvasDoc> {
  return apiJson<CanvasDoc>(BASE, { method: "POST", body: JSON.stringify(body) });
}

export function getCanvas(id: string): Promise<CanvasDoc> {
  return apiJson<CanvasDoc>(`${BASE}/${id}`);
}

export function patchCanvas(
  id: string,
  body: { title?: string; pinned?: boolean; project_id?: string },
): Promise<CanvasListItem> {
  return apiJson<CanvasListItem>(`${BASE}/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

export async function deleteCanvas(id: string): Promise<void> {
  await apiRaw(`${BASE}/${id}`, { method: "DELETE" });
}

export function duplicateCanvas(id: string): Promise<CanvasListItem> {
  return apiJson<CanvasListItem>(`${BASE}/${id}/duplicate`, { method: "POST" });
}

export function postCanvasOps(
  canvasId: string,
  body: CanvasOpsBody,
  signal?: AbortSignal,
): Promise<CanvasOpsResult> {
  return apiJson<CanvasOpsResult>(`${BASE}/${canvasId}/ops`, {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
}

/** 后端每次请求收 1–200 个素材 id。 */
export const ASSET_PREVIEW_BATCH = 200;

/**
 * 素材预览的分批取数（画布素材与模版示例共用）：先按出现顺序去重（与后端单次请求的去重一致）；
 * 没有 id 不发请求；超过 200 个按 200 分批并发，结果按原顺序合并。各接口只给自己的单批请求。
 */
export async function batchAssetPreviews(
  assetIds: readonly string[],
  fetchBatch: (batch: string[]) => Promise<{ items: CanvasAssetPreview[] }>,
): Promise<{ items: CanvasAssetPreview[] }> {
  const ids = [...new Set(assetIds)];
  if (ids.length === 0) return { items: [] };
  const batches: string[][] = [];
  for (let start = 0; start < ids.length; start += ASSET_PREVIEW_BATCH) {
    batches.push(ids.slice(start, start + ASSET_PREVIEW_BATCH));
  }
  const pages = await Promise.all(batches.map(fetchBatch));
  return { items: pages.flatMap((page) => page.items) };
}

/** 按画布归属人查素材预览（管理员只读查看别人的画布时也能看到素材）。 */
export function getAssetPreviews(
  canvasId: string,
  assetIds: readonly string[],
): Promise<{ items: CanvasAssetPreview[] }> {
  return batchAssetPreviews(assetIds, (batch) =>
    apiJson<{ items: CanvasAssetPreview[] }>("/api/v1/canvas/asset-previews", {
      method: "POST",
      body: JSON.stringify({ canvas_id: canvasId, asset_ids: batch }),
    }),
  );
}

export function listLibrary(params: { tab: LibraryTab; cursor?: string; limit?: number }): Promise<CanvasLibraryPage> {
  const qs = new URLSearchParams({ tab: params.tab });
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.cursor) qs.set("cursor", params.cursor);
  return apiJson<CanvasLibraryPage>(`/api/v1/canvas/library?${qs.toString()}`);
}

/** 创建运行被运行前检查拦下（422）：带问题清单，浮层据此定位字段。 */
export class CanvasRunRejected extends Error {
  problems: CanvasProblem[];
  constructor(message: string, problems: CanvasProblem[]) {
    super(message);
    this.name = "CanvasRunRejected";
    this.problems = problems;
  }
}

function rejectedFrom(error: unknown): CanvasRunRejected | null {
  if (!(error instanceof ApiError) || error.status !== 422 || typeof error.body !== "string") return null;
  try {
    const parsed = JSON.parse(error.body) as { detail?: { message?: unknown; problems?: unknown } };
    const detail = parsed.detail;
    if (!detail || !Array.isArray(detail.problems)) return null;
    const message = typeof detail.message === "string" ? detail.message : "还不能生成";
    return new CanvasRunRejected(message, detail.problems as CanvasProblem[]);
  } catch {
    return null;
  }
}

/** 运行全部的预览过期（409）：带回服务端重算的最新预览，前端换上它请用户再确认（spec §5.4）。 */
export class CanvasPreviewStale extends Error {
  preview: CanvasRunPreview;
  constructor(message: string, preview: CanvasRunPreview) {
    super(message);
    this.name = "CanvasPreviewStale";
    this.preview = preview;
  }
}

/** 运行前检查期间画布一直在被改（409 canvas_changed，第一部分 C20）：稍后再点一次即可。 */
export class CanvasChanged extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanvasChanged";
  }
}

function detailOf409(error: unknown): Record<string, unknown> | null {
  if (!(error instanceof ApiError) || error.status !== 409 || typeof error.body !== "string") return null;
  try {
    const detail = (JSON.parse(error.body) as { detail?: unknown }).detail;
    return typeof detail === "object" && detail !== null ? (detail as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function staleFrom(error: unknown): CanvasPreviewStale | null {
  const detail = detailOf409(error);
  if (detail?.code !== "preview_stale" || typeof detail.preview !== "object" || detail.preview === null) return null;
  return new CanvasPreviewStale(typeof detail.message === "string" ? detail.message : "设置有变化", detail.preview as CanvasRunPreview);
}

function changedFrom(error: unknown): CanvasChanged | null {
  const detail = detailOf409(error);
  if (detail?.code !== "canvas_changed") return null;
  return new CanvasChanged(typeof detail.message === "string" ? detail.message : "画布刚有改动，请稍后再点一次");
}

export function getCanvasModels(): Promise<CanvasModelCatalog> {
  return apiJson<CanvasModelCatalog>("/api/v1/canvas/models");
}

export function previewNodeRun(canvasId: string, nodeId: string): Promise<CanvasRunPreview> {
  return apiJson<CanvasRunPreview>(`${BASE}/${canvasId}/runs/preview`, {
    method: "POST",
    body: JSON.stringify({ scope: "node", node_id: nodeId }),
  });
}

export async function createNodeRun(canvasId: string, nodeId: string, force: boolean): Promise<CanvasRun> {
  try {
    return await apiJson<CanvasRun>(`${BASE}/${canvasId}/runs`, {
      method: "POST",
      body: JSON.stringify({ scope: "node", node_id: nodeId, force }),
    });
  } catch (error) {
    throw rejectedFrom(error) ?? changedFrom(error) ?? error;
  }
}

export function previewRunAll(canvasId: string): Promise<CanvasRunPreview> {
  return apiJson<CanvasRunPreview>(`${BASE}/${canvasId}/runs/preview`, {
    method: "POST",
    body: JSON.stringify({ scope: "all" }),
  });
}

export async function createRunAll(canvasId: string, previewDigest: string): Promise<CanvasRun> {
  try {
    return await apiJson<CanvasRun>(`${BASE}/${canvasId}/runs`, {
      method: "POST",
      body: JSON.stringify({ scope: "all", preview_digest: previewDigest }),
    });
  } catch (error) {
    throw rejectedFrom(error) ?? staleFrom(error) ?? changedFrom(error) ?? error;
  }
}

export function stopCanvasRun(canvasId: string, runId: string): Promise<CanvasRun> {
  return apiJson<CanvasRun>(`${BASE}/${canvasId}/runs/${runId}/stop`, { method: "POST" });
}

export function getCanvasState(canvasId: string): Promise<CanvasState> {
  return apiJson<CanvasState>(`${BASE}/${canvasId}/state`);
}

export function getNodeRunLocation(nodeRunId: string): Promise<NodeRunLocation> {
  return apiJson<NodeRunLocation>(`/api/v1/canvas/node-runs/${encodeURIComponent(nodeRunId)}`);
}
