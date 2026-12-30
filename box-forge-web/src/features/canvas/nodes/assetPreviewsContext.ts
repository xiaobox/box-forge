import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import type { AssetPreviewsStatus } from "../hooks/useAssetPreviews";
import type { CanvasAssetPreview } from "../types";
import { createAssetPreviewStore, type AssetPreviewStore } from "./assetPreviewStore";

const EMPTY_STORE = createAssetPreviewStore();

/** 编辑页的素材预览仓库（引用不变；预览表更新不经 context 传播）。画布之外是空仓库。 */
export const AssetPreviewStoreContext = createContext<AssetPreviewStore>(EMPTY_STORE);

/**
 * 播放 / 原图地址加载失败时通知画布（地址可能过期，由画布决定要不要重签）；返回是否真的会换来新地址。
 * 画布之外为空操作。
 */
export const AssetPreviewRefreshContext = createContext<(assetId: string) => boolean>(() => false);

/** 这一批预览取没取到（没取到时画布顶部说明并给「重试」，卡片放安静的占位）。画布之外恒为「没问题」。 */
export const AssetPreviewStatusContext = createContext<AssetPreviewsStatus>({ state: "ok" });

/** undefined = 还没取到；available=false = 已删除或不是本人的。只订阅这一件：别的素材的预览变了不重渲染。 */
export function useAssetPreview(assetId: string | null): CanvasAssetPreview | undefined {
  const store = useContext(AssetPreviewStoreContext);
  const subscribe = useCallback(
    (listener: () => void) => (assetId ? store.subscribe(assetId, listener) : () => {}),
    [store, assetId],
  );
  return useSyncExternalStore(subscribe, () => (assetId ? store.get(assetId) : undefined));
}

/** 整张表（模型区判断附件能不能用等少数地方，浮层里只有一个实例）。 */
export function useAssetPreviewMap(): ReadonlyMap<string, CanvasAssetPreview> {
  const store = useContext(AssetPreviewStoreContext);
  const subscribe = useCallback((listener: () => void) => store.subscribe(null, listener), [store]);
  return useSyncExternalStore(subscribe, store.all);
}

export function useRefreshAssetPreview(): (assetId: string) => boolean {
  return useContext(AssetPreviewRefreshContext);
}

export function useAssetPreviewStatus(): AssetPreviewsStatus {
  return useContext(AssetPreviewStatusContext);
}
