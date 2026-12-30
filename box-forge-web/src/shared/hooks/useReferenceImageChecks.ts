import { useQueries } from "@tanstack/react-query";
import { useAuthStore } from "../../features/auth/store";
import { getAssetDownloadUrl } from "../../features/image-to-video/api";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { validateImageMetadata, type ImageInputConstraints } from "../../features/image-to-video/lib/imageUploadLimits";
import { READ_IMAGE_SOURCE, IMAGE_METADATA_CHECKING, IMAGE_METADATA_FAILED, referenceImageMetadataOptions } from "./referenceImageMetadata";

/** Page-level gate shares metadata with picker previews. Only TIFF-capable slots need this extra read. */
export function useReferenceImageChecks(ids: (string | null)[], constraintsByPosition: ReadonlyMap<number, ImageInputConstraints>) {
  const token = useAuthStore((s) => s.token);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const sessionVersion = useAuthStore((s) => s.sessionVersion);
  const items = ids.flatMap((id, position) => id && constraintsByPosition.get(position)?.allowedMimeTypes?.includes("image/tiff") ? [{id, constraints: constraintsByPosition.get(position)!}] : []);
  const downloads = useQueries({ queries: items.map(({id}) => ({queryKey:[...QUERY_KEYS.assetDownloadUrl.key,id],queryFn:()=>getAssetDownloadUrl(id),retry:false,staleTime:5*60*1000})) });
  const metadata = useQueries({ queries: items.map(({id}, i) => ({ ...referenceImageMetadataOptions(id, {token,userId,sessionVersion}, READ_IMAGE_SOURCE),enabled:downloads[i]?.data?.mime_type === "image/tiff" && !!token && !!userId })) });
  const errors = items.map(({constraints}, i) => {
    const download = downloads[i];
    if (download.isPending || download.isFetching) return IMAGE_METADATA_CHECKING;
    if (download.isError) return IMAGE_METADATA_FAILED;
    const raw = download.data;
    if (raw?.mime_type !== "image/tiff") return null;
    if (!token || !userId) return "请重新登录后检查参考图";
    const query = metadata[i];
    if (query.isPending || query.isFetching) return IMAGE_METADATA_CHECKING;
    if (query.isError || !query.data) return IMAGE_METADATA_FAILED;
    return validateImageMetadata({mimeType:query.data.mime_type,sizeBytes:query.data.size_bytes,width:query.data.width,height:query.data.height},constraints);
  });
  const error = errors.find(Boolean) ?? null;
  const canRetry = downloads.some((q)=>q.isError) || metadata.some((q)=>q.isError);
  function retry() { downloads.forEach((q,i)=>{if(q.isError) void q.refetch(); if(metadata[i].isError) void metadata[i].refetch();}); }
  return {error,canRetry,retry};
}
