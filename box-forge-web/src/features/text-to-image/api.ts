import { apiFetch, apiJson, ApiError } from "../../lib/api";
import { userScopeKey, type UserScope } from "../../lib/userScopeKey";
import type {
  AssetBatchDeleteRequest,
  AssetBatchDeleteResponse,
  AssetDownloadUrl,
  Generation,
  GenerationCreate,
  GenerationKindFilter,
  GenerationStatus,
  LibraryProjectFacet,
  ModelInfo,
} from "../../lib/types";

// Re-export so existing import sites (`from "../api"`) keep working without churn.
export type { GenerationKindFilter } from "../../lib/types";

export const MODELS_QUERY_KEY = ["models"] as const;

export function modelsQueryKey(user: UserScope | null | undefined) {
  return [...MODELS_QUERY_KEY, ...userScopeKey(user)] as const;
}

export function listModels(): Promise<ModelInfo[]> {
  return apiJson<ModelInfo[]>("/api/v1/models");
}

export function createGeneration(payload: GenerationCreate): Promise<Generation> {
  return apiJson<Generation>("/api/v1/generations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getGeneration(id: string): Promise<Generation> {
  return apiJson<Generation>(`/api/v1/generations/${id}`);
}

export interface ListGenerationsOptions {
  /** 每页大小，默认 20。 */
  limit?: number;
  /** keyset 翻页：仅返 created_at < before（ISO 字符串）。 */
  before?: string;
  /** 与 before 联用的 tiebreaker：(created_at, id) 二元 keyset，等值时间戳不丢行。 */
  before_id?: string;
  /** date 下界：仅返 created_at >= since（ISO 字符串）。 */
  since?: string;
  /** kind 过滤；多值 OR。空数组 / undefined = 全部。 */
  kind?: GenerationKindFilter[];
  /** status 过滤；多值 OR。空数组 / undefined = 全部。 */
  status?: GenerationStatus[];
  /** 项目过滤；多值 OR。空数组 / undefined = 全部。URL key 用单数 project_id 与后端对齐。 */
  project_ids?: string[];
  /**
   * true 时仅返还有存活产物的 generation。Library 是 asset 视图：零产物行
   * （失败 / 产物全删 / 运行中）永不展示，却会占满 keyset 分页页面把真作品
   * 挤出前几页 → 空态死锁。
   */
  has_outputs?: boolean;
  /**
   * true 时按生成页作品流口径过滤：在途 / 失败 / 还有存活产物的行；产物全删的
   * succeeded 行不返（生产实测最近 100 条里 95 条是这种行，不滤会让每页只剩 1–3 行可见）。
   */
  feed_visible?: boolean;
  /** "canvas" 时只返来自画布的生成（我的作品「来自画布」筛选）；undefined = 全部。 */
  origin?: "canvas";
}

/**
 * 列锻造记录。无参 = 最近 20 条；传 before 翻页；传 kind 过滤。
 *
 * 兼容老调用 `listGenerations(20)`：第一个参数是 number 时按 limit 处理。
 */
export function listGenerations(
  optsOrLimit: ListGenerationsOptions | number = {},
): Promise<Generation[]> {
  const opts: ListGenerationsOptions =
    typeof optsOrLimit === "number" ? { limit: optsOrLimit } : optsOrLimit;
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit ?? 20));
  if (opts.before) params.set("before", opts.before);
  if (opts.before_id) params.set("before_id", opts.before_id);
  if (opts.since) params.set("since", opts.since);
  for (const k of opts.kind ?? []) params.append("kind", k);
  for (const s of opts.status ?? []) params.append("status", s);
  for (const p of opts.project_ids ?? []) params.append("project_id", p);
  if (opts.has_outputs) params.set("has_outputs", "true");
  if (opts.feed_visible) params.set("feed_visible", "true");
  if (opts.origin) params.set("origin", opts.origin);
  return apiJson<Generation[]>(`/api/v1/generations?${params.toString()}`);
}

export function listProjectFacets(): Promise<LibraryProjectFacet[]> {
  return apiJson<LibraryProjectFacet[]>("/api/v1/generations/project-facets");
}

export function getAssetDownloadUrl(assetId: string): Promise<AssetDownloadUrl> {
  return apiJson<AssetDownloadUrl>(`/api/v1/assets/${assetId}/download-url`);
}

export async function deleteAsset(assetId: string): Promise<void> {
  const res = await apiFetch(`/api/v1/assets/${assetId}`, { method: "DELETE" });
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
}

export async function batchDeleteAssets(
  assetIds: string[],
): Promise<AssetBatchDeleteResponse> {
  return apiJson<AssetBatchDeleteResponse>("/api/v1/assets/batch_delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ asset_ids: assetIds } satisfies AssetBatchDeleteRequest),
  });
}
