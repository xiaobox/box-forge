import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImageOff } from "lucide-react";
import { ForgeShimmer } from "../../../shared/loading";
import { getAssetDownloadUrl } from "../api";
import { retryUnlessClientError } from "../lib/assetUrlQuery";
import { ASSET_URL_QUERY_KEY_PREFIX } from "../queryKeys";

// 多槽模型的空槽占位（后端 NIL_ASSET_ID），不是真实素材。
const NIL_ASSET_ID = "00000000-0000-0000-0000-000000000000";

function InputThumb({ assetId, index }: { assetId: string; index: number }) {
  const { data, isPending, isError } = useQuery({
    queryKey: [...ASSET_URL_QUERY_KEY_PREFIX, assetId],
    queryFn: () => getAssetDownloadUrl(assetId),
    staleTime: 30 * 60 * 1000,
    retry: retryUnlessClientError,
  });
  const [imgFailed, setImgFailed] = useState(false);
  const src = data?.thumbnail_url ?? data?.download_url ?? null;
  const label = `参考图 ${index + 1}`;
  const unavailable = !isPending && (isError || imgFailed || !src);
  return (
    <li
      title={unavailable ? `${label} 已不可用` : label}
      className="relative h-14 w-14 overflow-hidden rounded-md border border-border bg-surface-2"
    >
      {isPending ? (
        <ForgeShimmer className="h-full w-full" />
      ) : !unavailable && src ? (
        <img
          src={src}
          alt={label}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          role="img"
          aria-label={`${label} 已不可用`}
          className="flex h-full w-full items-center justify-center text-fg-subtle"
        >
          <ImageOff size={14} strokeWidth={1.5} aria-hidden />
        </span>
      )}
    </li>
  );
}

/** 文本作品详情：生成时一起看的输入图片（text spec §5.1）。 */
export function InputImageStrip({ assetIds }: { assetIds: string[] }) {
  const ids = assetIds.filter((id) => id !== NIL_ASSET_ID);
  if (ids.length === 0) return null;
  return (
    <section data-testid="input-image-strip" className="space-y-2">
      <p className="text-2xs font-semibold uppercase tabular-nums tracking-[0.16em] text-fg-subtle">
        输入图片 · {ids.length}
      </p>
      <ul className="flex flex-wrap gap-2">
        {ids.map((id, i) => (
          // 同一张图可能被放进多个槽，key 带序号防重复。
          <InputThumb key={`${i}-${id}`} assetId={id} index={i} />
        ))}
      </ul>
    </section>
  );
}
