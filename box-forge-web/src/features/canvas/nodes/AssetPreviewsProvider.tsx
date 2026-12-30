import { useLayoutEffect, useState, type ReactNode } from "react";
import { useAssetPreviews } from "../hooks/useAssetPreviews";
import { useOutputIdsKey } from "../hooks/useCanvasState";
import { AssetPreviewRefreshContext, AssetPreviewStatusContext, AssetPreviewStoreContext } from "./assetPreviewsContext";
import { createAssetPreviewStore } from "./assetPreviewStore";

/**
 * 编辑页里所有节点卡片、浮层共用的素材预览：文档里的素材，并上各节点当前结果的作品（状态里的
 * output_asset_ids，卡片上的结果、@ 候选里上游的结果缩略图与文字摘录都靠它）。单独一层组件：
 * 预览表更新时只有这一层和读到变化的那几件素材的卡片重渲染，children 是上层建好的元素，顶栏、工具栏等不跟着重渲染。
 */
export function AssetPreviewsProvider({ canvasId, children }: { canvasId: string; children: ReactNode }) {
  const outputs = useOutputIdsKey(canvasId);
  const { previews, refreshExpired, status } = useAssetPreviews(canvasId, outputs);
  const [store] = useState(() => createAssetPreviewStore(previews));
  // 绘制前发布：卡片读到的总是这一轮的表；只有引用变了的 id 收到通知
  useLayoutEffect(() => store.publish(previews), [store, previews]);
  return (
    <AssetPreviewStoreContext.Provider value={store}>
      <AssetPreviewRefreshContext.Provider value={refreshExpired}>
        <AssetPreviewStatusContext.Provider value={status}>{children}</AssetPreviewStatusContext.Provider>
      </AssetPreviewRefreshContext.Provider>
    </AssetPreviewStoreContext.Provider>
  );
}
