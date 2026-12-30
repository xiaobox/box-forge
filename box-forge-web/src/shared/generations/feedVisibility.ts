import type { Generation } from "../../lib/types";
import { isGenerationInFlight } from "./routes";

/**
 * 作品流可见性：在途要看进度、失败要看原因 + 重试、成功要有产物；
 * 产物全删的成功行与 cancelled 行不占位（spec 2026-08-27-generation-feed §3）。
 */
export function isFeedVisible(g: Pick<Generation, "status" | "output_asset_ids">): boolean {
  if (isGenerationInFlight(g)) return true;
  if (g.status === "failed") return true;
  return (g.status === "succeeded" || g.status === "partial") && g.output_asset_ids.length > 0;
}
