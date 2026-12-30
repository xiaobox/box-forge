import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getAssetDownloadUrl } from "../../features/library/api";
import { ASSET_URL_QUERY_KEY_PREFIX } from "../../features/library/queryKeys";
import type { AssetViewerSibling } from "../components/forge";

interface Input {
  /** 弹层开着时才去取兄弟作品的下载地址。 */
  open: boolean;
  /** 打开时看的那一件（entry）。 */
  assetId: string;
  /** entry 的下载地址（调用方已解析好）。 */
  url: string;
  thumbnailUrl?: string | null;
  isResolvingUrl?: boolean;
  urlError?: string | null;
  durationSeconds?: number | null;
  /** 同一次生成的全部结果（含 entry，按结果顺序）；长度 ≤ 1 时不左右翻。 */
  siblingAssetIds?: readonly string[];
}

/** 作品详情当前正在看的那一件：地址、封面、加载与出错状态，以及左右翻用的兄弟列表。 */
export interface ActiveAsset {
  assetId: string;
  setAssetId: (assetId: string) => void;
  isOnEntry: boolean;
  url: string;
  thumbnailUrl: string | null;
  isResolving: boolean;
  urlError: string | null;
  durationSeconds: number | null;
  siblings: AssetViewerSibling[];
}

/**
 * 多张结果左右翻：entry 用调用方给的地址，切到兄弟时按需取它的下载地址（与作品卡片共用 ["asset-url", id] 缓存）。
 * 换了 entry（重开弹层）时回到 entry。
 */
export function useActiveAsset({
  open,
  assetId,
  url,
  thumbnailUrl = null,
  isResolvingUrl = false,
  urlError = null,
  durationSeconds = null,
  siblingAssetIds,
}: Input): ActiveAsset {
  const [activeAssetId, setActiveAssetId] = useState(assetId);
  // 换了 entry（重开弹层看另一件）：回到 entry。在渲染中按上一次的 entry 比对调整，不用副作用
  const [entry, setEntry] = useState(assetId);
  if (entry !== assetId) {
    setEntry(assetId);
    setActiveAssetId(assetId);
  }

  const isOnEntry = activeAssetId === assetId;
  const siblingQuery = useQuery({
    queryKey: [...ASSET_URL_QUERY_KEY_PREFIX, activeAssetId],
    queryFn: () => getAssetDownloadUrl(activeAssetId),
    enabled: open && !isOnEntry,
    staleTime: 30 * 60 * 1000,
  });

  const siblings: AssetViewerSibling[] =
    siblingAssetIds && siblingAssetIds.length > 1
      ? siblingAssetIds.map((aid) => ({
          asset_id: aid,
          thumbnail_url: `/api/v1/assets/${aid}/thumb`,
        }))
      : [];

  return {
    assetId: activeAssetId,
    setAssetId: setActiveAssetId,
    isOnEntry,
    url: isOnEntry ? url : (siblingQuery.data?.download_url ?? ""),
    thumbnailUrl: isOnEntry
      ? thumbnailUrl
      : (siblingQuery.data?.thumbnail_url ?? `/api/v1/assets/${activeAssetId}/thumb`),
    isResolving: isOnEntry ? isResolvingUrl : siblingQuery.isLoading,
    urlError: isOnEntry ? urlError : siblingQuery.isError ? "切换图片时拉取下载链接失败" : null,
    durationSeconds: isOnEntry ? durationSeconds : (siblingQuery.data?.duration_seconds ?? null),
    siblings,
  };
}
