import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../features/auth/store";
import { validateImageMetadata, type ImageInputConstraints } from "../../features/image-to-video/lib/imageUploadLimits";
import { READ_IMAGE_SOURCE, type ImageMetadataSource, IMAGE_METADATA_CHECKING, IMAGE_METADATA_FAILED, referenceImageMetadataOptions } from "./referenceImageMetadata";

/** TIFF checks use the same session-scoped cache as upload and submit. Native images keep their existing permission contract. */
export function useReferenceImageMetadata(assetId: string | null, mime: string | null | undefined, constraints?: ImageInputConstraints, source: ImageMetadataSource = READ_IMAGE_SOURCE) {
  const token = useAuthStore((s) => s.token);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const sessionVersion = useAuthStore((s) => s.sessionVersion);
  const required = !!assetId && mime === "image/tiff";
  const enabled = required && !!token && !!userId;
  const query = useQuery({ ...referenceImageMetadataOptions(assetId ?? "", { token, userId, sessionVersion }, source), enabled });
  const checking = enabled && (query.isPending || query.isFetching);
  const validationError = query.data && constraints ? validateImageMetadata({mimeType:query.data.mime_type,sizeBytes:query.data.size_bytes,width:query.data.width,height:query.data.height}, constraints) : null;
  const error = !required ? null : !enabled ? "请重新登录后检查参考图" : checking ? IMAGE_METADATA_CHECKING : query.isError ? IMAGE_METADATA_FAILED : validationError;
  return { metadata: enabled ? query.data : undefined, checking, error, canRetry: enabled && !checking && query.isError, retry: query.refetch };
}
