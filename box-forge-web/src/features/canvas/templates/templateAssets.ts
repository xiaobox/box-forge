import { collectAssetIds } from "../hooks/useAssetPreviews";
import type { CanvasTemplateDetail } from "../types";

/** 预览一张模版要取的示例文件：快照里的输入素材与附件（与画布同一套收集）+ 每个生成节点的示例结果；去重、排序（作查询键）。 */
export function templateAssetIds(detail: Pick<CanvasTemplateDetail, "snapshot" | "examples">): string[] {
  const ids = new Set(collectAssetIds(detail.snapshot));
  for (const example of Object.values(detail.examples)) ids.add(example.asset_id);
  return [...ids].sort();
}
