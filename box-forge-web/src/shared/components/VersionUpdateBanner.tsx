import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import {
  CLIENT_APP_VERSION,
  fetchPublishedFrontendVersion,
} from "../../lib/api";

export const VERSION_UPDATE_REFETCH_INTERVAL_MS = 60 * 1000;

export function isRefreshableFrontendUpdate(
  currentVersion: string,
  publishedVersion: string | null | undefined,
) {
  const current = currentVersion.trim();
  const published = publishedVersion?.trim() ?? "";
  return Boolean(
    current &&
      current !== "dev" &&
      published &&
      published !== "dev" &&
      published !== current,
  );
}

export function VersionUpdateBanner() {
  const { data } = useQuery({
    queryKey: ["frontend-version"],
    queryFn: fetchPublishedFrontendVersion,
    enabled: CLIENT_APP_VERSION !== "dev",
    staleTime: 0,
    refetchInterval: VERSION_UPDATE_REFETCH_INTERVAL_MS,
    refetchOnWindowFocus: true,
  });

  const shouldShow = isRefreshableFrontendUpdate(CLIENT_APP_VERSION, data?.version);

  if (!shouldShow) return null;

  return (
    <div className="sticky top-16 z-30 border-b border-spark-500/25 bg-spark-500/[0.12] backdrop-blur-xl">
      <div className="mx-auto flex max-w-[2160px] items-center justify-between gap-3 px-4 py-2 text-[12px] text-spark-100 sm:px-8 xl:px-12">
        <span className="min-w-0 leading-snug">
          新版本已准备好，刷新后生效
        </span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-spark-300/35 bg-spark-300/10 px-2.5 text-[12px] font-medium text-spark-50 transition-colors duration-instant hover:bg-spark-300/[0.18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spark-300/35"
        >
          <RefreshCw size={13} strokeWidth={1.9} />
          刷新
        </button>
      </div>
    </div>
  );
}
