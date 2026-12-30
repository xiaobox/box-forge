import { ApiError, apiFetch, apiJson } from "../../lib/api";
import type { DiscoverKind } from "../discover/hooks/useDiscoverFilters";
import type { Collection, FavoriteFeedPage, FavoriteMutationResult, FavoriteRef } from "./types";

// 204 No Content：apiJson 会无条件 res.json() 解析空 body 抛错，改走 apiFetch；
// apiFetch 不在非 2xx 时抛，所以这里手动对齐 apiJson 的 ApiError 语义。
async function apiNoContent(path: string, init: RequestInit): Promise<void> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
}

export async function fetchFavoriteRefs(): Promise<FavoriteRef[]> {
  const r = await apiJson<{ items: FavoriteRef[] }>("/api/v1/favorites/ids");
  return r.items;
}

export function putFavorite(assetId: string): Promise<FavoriteMutationResult> {
  return apiJson<FavoriteMutationResult>(`/api/v1/favorites/${assetId}`, { method: "PUT" });
}

export function deleteFavorite(assetId: string): Promise<FavoriteMutationResult> {
  return apiJson<FavoriteMutationResult>(`/api/v1/favorites/${assetId}`, { method: "DELETE" });
}

export async function fetchCollections(): Promise<Collection[]> {
  const r = await apiJson<{ items: Collection[] }>("/api/v1/collections");
  return r.items;
}

export function createCollection(name: string): Promise<Collection> {
  return apiJson<Collection>("/api/v1/collections", { method: "POST", body: JSON.stringify({ name }) });
}

export function renameCollection(id: string, name: string): Promise<void> {
  return apiNoContent(`/api/v1/collections/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

export function deleteCollection(id: string): Promise<void> {
  return apiNoContent(`/api/v1/collections/${id}`, { method: "DELETE" });
}

export function moveFavorite(assetId: string, collectionId: string): Promise<void> {
  return apiNoContent(`/api/v1/favorites/${assetId}`, {
    method: "PATCH",
    body: JSON.stringify({ collection_id: collectionId }),
  });
}

export function batchMoveFavorites(
  assetIds: string[],
  collectionId: string,
): Promise<{ moved_count: number }> {
  return apiJson<{ moved_count: number }>("/api/v1/favorites/batch_move", {
    method: "POST",
    body: JSON.stringify({ asset_ids: assetIds, collection_id: collectionId }),
  });
}

export interface FetchFavoritesFeedOptions {
  cursor?: string;
  limit?: number;
  kind?: Exclude<DiscoverKind, "all">;
  collectionId?: string;
}

export function fetchFavoritesFeed(opts: FetchFavoritesFeedOptions): Promise<FavoriteFeedPage> {
  const p = new URLSearchParams();
  p.set("limit", String(opts.limit ?? 24));
  if (opts.cursor) p.set("cursor", opts.cursor);
  if (opts.kind) p.set("kind", opts.kind);
  if (opts.collectionId) p.set("collection_id", opts.collectionId);
  return apiJson<FavoriteFeedPage>(`/api/v1/favorites/feed?${p.toString()}`);
}
