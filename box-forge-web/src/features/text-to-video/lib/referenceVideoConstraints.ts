import { getVideoDimensionError } from "../../../shared/generation-requests/videoDimensions";

export function referenceVideoMinPixels(modelId: string | undefined): number | undefined {
  return modelId === "doubao-seedance-2-0-260128" || modelId === "doubao-seedance-2-0-r2v"
    ? 407696
    : undefined;
}

export function referenceVideoDimensionError(
  modelId: string,
  meta: { width?: number | null; height?: number | null } | undefined,
): string | null {
  const minPixels = referenceVideoMinPixels(modelId);
  if (minPixels == null) return null;
  if (!meta?.width || !meta.height) return "参考视频尺寸无法识别，请重新上传有效的视频后再生成。";
  return getVideoDimensionError(meta.width, meta.height, { minPixels });
}
