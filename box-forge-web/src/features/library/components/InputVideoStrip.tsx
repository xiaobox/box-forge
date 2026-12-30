import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Film } from "lucide-react";
import { ForgeShimmer } from "../../../shared/loading";
import { getAssetDownloadUrl } from "../api";
import { retryUnlessClientError } from "../lib/assetUrlQuery";
import { ASSET_URL_QUERY_KEY_PREFIX } from "../queryKeys";

/** 文本作品详情：生成时一起看的那段视频（spec 2026-10-12 §6.6）。只展示，不给下载和跳转。 */
export function InputVideoStrip({ assetId }: { assetId: string | null }) {
  const { data, isPending, isError } = useQuery({
    queryKey: [...ASSET_URL_QUERY_KEY_PREFIX, assetId],
    queryFn: () => getAssetDownloadUrl(assetId as string),
    enabled: assetId !== null,
    staleTime: 30 * 60 * 1000,
    retry: retryUnlessClientError,
  });
  const [failed, setFailed] = useState(false);
  if (assetId === null) return null;
  // 上传的视频没有缩略图：不把视频文件当图片加载，显示图标
  const thumb = failed ? null : (data?.thumbnail_url ?? null);
  return (
    <section data-testid="input-video-strip" className="space-y-2">
      <p className="text-2xs font-semibold uppercase tabular-nums tracking-[0.16em] text-fg-subtle">输入视频</p>
      <div className="flex items-center gap-2">
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-border bg-surface-2">
          {isPending ? (
            <ForgeShimmer className="h-full w-full" />
          ) : thumb ? (
            <img
              src={thumb}
              alt="输入视频"
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span
              role="img"
              aria-label={isError ? "输入视频已不可用" : "输入视频"}
              title={isError ? "输入视频已不可用" : "输入视频"}
              className="flex h-full w-full items-center justify-center text-fg-subtle"
            >
              <Film size={14} strokeWidth={1.5} aria-hidden />
            </span>
          )}
        </div>
        {/* 已删除的视频和没有缩略图的视频图标相同，靠这行字区分；读屏已由图标的名称说过一遍 */}
        {isError && (
          <span aria-hidden className="text-xs text-fg-muted">
            已不可用
          </span>
        )}
      </div>
    </section>
  );
}
