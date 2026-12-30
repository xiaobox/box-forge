import { apiJson } from "../../lib/api";
import type { Generation } from "../../lib/types";

/** Fetch a single generation by id for reuse / do-same flows. */
export async function getGenerationById(id: string): Promise<Generation> {
  return apiJson<Generation>(`/api/v1/generations/${id}`);
}

interface AliveResponse {
  alive_ids: string[];
}

/**
 * Probe which input asset ids are still alive (asset row not soft-deleted).
 *
 * Backed by POST /api/v1/assets/alive — one DB query, zero S3 calls. Replaces
 * the legacy N×download-url probe that triggered N presigned-URL signs
 * (200-500ms 卡顿 on reuse 回填 with ~3-4 reference images). Best-effort: any
 * unexpected error is swallowed and treated as "all dead" (caller's
 * reconcile-with-empty-set path applies, never throws upstream).
 */
export async function probeLiveAssetIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  try {
    const res = await apiJson<AliveResponse>("/api/v1/assets/alive", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    return new Set(res.alive_ids);
  } catch {
    return new Set();
  }
}
