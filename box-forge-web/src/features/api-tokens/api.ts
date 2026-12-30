import { apiFetch, apiJson, ApiError } from "../../lib/api";
import type { ApiToken, ApiTokenCreate, ApiTokenCreated } from "../../lib/types";

/** GET /api/v1/api-tokens — list caller's tokens (no plaintext). */
export function listApiTokens(): Promise<ApiToken[]> {
  return apiJson<ApiToken[]>("/api/v1/api-tokens");
}

/**
 * POST /api/v1/api-tokens — create a new PAT.
 * Returns `ApiTokenCreated` containing the plaintext token ONCE.
 * Caller MUST NOT cache this in TanStack Query or persisted state.
 */
export function createApiToken(payload: ApiTokenCreate): Promise<ApiTokenCreated> {
  return apiJson<ApiTokenCreated>("/api/v1/api-tokens", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * DELETE /api/v1/api-tokens/{id} — revoke a token (204).
 * 404 = not found or wrong owner (anti-probing).
 */
export async function revokeApiToken(tokenId: string): Promise<void> {
  const res = await apiFetch(`/api/v1/api-tokens/${tokenId}`, { method: "DELETE" });
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
}
