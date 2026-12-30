import { apiJson, apiRaw } from "../../lib/api";
import type { SpriteExtractResult, SpriteMethod, ToolkitConfig } from "../../lib/types";

export const TOOLKIT_CONFIG_QUERY_KEY = ["toolkit", "config"] as const;

export function getToolkitConfig(): Promise<ToolkitConfig> {
  return apiJson<ToolkitConfig>("/api/v1/toolkit/sprite/config");
}

export interface SpriteExtractInput {
  file?: File;
  assetId?: string;
  method: SpriteMethod;
  sensitivity: number;
  minArea: number;
  pad: number;
}

export async function extractSprites(input: SpriteExtractInput): Promise<SpriteExtractResult> {
  const fd = new FormData();
  if (input.file) fd.append("file", input.file);
  if (input.assetId) fd.append("asset_id", input.assetId);
  fd.append("method", input.method);
  fd.append("sensitivity", String(input.sensitivity));
  fd.append("min_area", String(input.minArea));
  fd.append("pad", String(input.pad));

  const res = await apiRaw("/api/v1/toolkit/sprite/extract", { method: "POST", body: fd });
  return (await res.json()) as SpriteExtractResult;
}
