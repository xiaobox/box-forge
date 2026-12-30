import { queryOptions } from "@tanstack/react-query";
import { captureAuthIdentity, isCurrentAuthIdentity, type AuthRequestIdentity } from "../../features/auth/store";
import { apiJson } from "../../lib/api";
import { QUERY_KEYS } from "../../lib/queryKeys";

export interface ReferenceImageMetadata {
  width: number;
  height: number;
  mime_type: string;
  size_bytes: number;
  preview_data_url: string | null;
}
export type ImageMetadataSource = { kind: "owner-upload" } | { kind: "read" } | { kind: "template"; templateId: string };
export const OWNER_IMAGE_SOURCE: ImageMetadataSource = {kind:"owner-upload"};
export const READ_IMAGE_SOURCE: ImageMetadataSource = {kind:"read"};

function imageMetadataEndpoint(assetId: string, source: ImageMetadataSource): string {
  const id = encodeURIComponent(assetId);
  return source.kind === "template"
    ? `/api/v1/canvas-templates/${encodeURIComponent(source.templateId)}/assets/${id}/image-preview`
    : `/api/v1/assets/${id}/${source.kind === "owner-upload" ? "image-metadata" : "image-preview"}`;
}

export const IMAGE_METADATA_FAILED = "无法读取参考图，请重新检查或换一个文件";
export const IMAGE_METADATA_CHECKING = "正在检查参考图…";
const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/bmp", "image/gif", "image/tiff"]);

export async function fetchReferenceImageMetadata(assetId: string, identity: AuthRequestIdentity, signal: AbortSignal, source: ImageMetadataSource = OWNER_IMAGE_SOURCE): Promise<ReferenceImageMetadata> {
      if (!identity.token || !identity.userId || !isCurrentAuthIdentity(identity)) throw new Error("登录状态已变化");
      const metadata = await apiJson<ReferenceImageMetadata>(imageMetadataEndpoint(assetId, source), { method: "POST", signal });
      if (!isCurrentAuthIdentity(identity)) throw new Error("登录状态已变化");
      if (!metadata || ![metadata.width, metadata.height, metadata.size_bytes].every((v) => Number.isSafeInteger(v) && v > 0) || !IMAGE_MIMES.has(metadata.mime_type) || metadata.width * metadata.height > 64_000_000 || metadata.size_bytes > 50 * 1024 * 1024 ||
        (metadata.preview_data_url !== null && (typeof metadata.preview_data_url !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(metadata.preview_data_url) || metadata.preview_data_url.length > 23 + 4 * Math.ceil(256 * 1024 / 3))) ||
        (metadata.mime_type === "image/tiff" && !metadata.preview_data_url)) throw new Error(IMAGE_METADATA_FAILED);
      return metadata;
}

export function referenceImageMetadataOptions(assetId: string, identity: AuthRequestIdentity = captureAuthIdentity(), source: ImageMetadataSource = OWNER_IMAGE_SOURCE) {
  return queryOptions({
    queryKey: [...QUERY_KEYS.referenceImageMetadata.key, assetId, source.kind, source.kind === "template" ? source.templateId : null, identity.userId, identity.sessionVersion],
    queryFn: ({ signal }) => fetchReferenceImageMetadata(assetId, identity, signal, source),
    staleTime: Infinity,
    retry: false,
    refetchOnMount: false,
  });
}

export function referenceImagePreviewSource(mime: string | null | undefined, url: string | null, preview?: string | null): string | null {
  return mime === "image/tiff" ? preview ?? null : url;
}
