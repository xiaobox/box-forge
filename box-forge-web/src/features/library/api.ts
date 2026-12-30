import { apiJson } from "../../lib/api";
import type { AssetText } from "../../lib/types";

// re-export from text-to-image/api.ts —— Library 用同样的 list/download endpoints
export {
  batchDeleteAssets,
  deleteAsset,
  getAssetDownloadUrl,
  listGenerations,
  listProjectFacets,
} from "../text-to-image/api";
export type { GenerationKindFilter } from "../text-to-image/api";
export type { Generation, LibraryProjectFacet } from "../../lib/types";

/** 文本作品全文走 API（浏览器不直连对象存储）。 */
export function getAssetText(assetId: string): Promise<AssetText> {
  return apiJson<AssetText>(`/api/v1/assets/${assetId}/text`);
}
