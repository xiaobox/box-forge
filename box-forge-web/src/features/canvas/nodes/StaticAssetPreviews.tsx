import { useLayoutEffect, useState, type ReactNode } from "react";
import type { CanvasAssetPreview } from "../types";
import { AssetPreviewStoreContext } from "./assetPreviewsContext";
import { createAssetPreviewStore } from "./assetPreviewStore";

/** 给局部组件一份固定的素材预览（测试、编辑页之外的预览）：表一换就整份发布。 */
export function StaticAssetPreviews({
  previews,
  children,
}: {
  previews: ReadonlyMap<string, CanvasAssetPreview>;
  children: ReactNode;
}) {
  const [store] = useState(() => createAssetPreviewStore(previews));
  useLayoutEffect(() => store.publish(previews), [store, previews]);
  return <AssetPreviewStoreContext.Provider value={store}>{children}</AssetPreviewStoreContext.Provider>;
}
