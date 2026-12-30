export interface VideoInputConstraints {
  minPixels?: number | null;
  minWidth?: number | null;
  minHeight?: number | null;
  maxWidth?: number | null;
  maxHeight?: number | null;
}

export function getVideoDimensionError(
  width: number,
  height: number,
  constraints: VideoInputConstraints = {},
): string | null {
  if (constraints.minPixels != null && width * height < constraints.minPixels) {
    return `参考视频总像素须 ≥ ${constraints.minPixels}（当前 ${width}×${height} = ${width * height}）；请换用更高分辨率的视频。`;
  }
  if (constraints.minWidth != null && width < constraints.minWidth) {
    return `视频宽度须 ≥ ${constraints.minWidth}px（当前 ${width}px）`;
  }
  if (constraints.minHeight != null && height < constraints.minHeight) {
    return `视频高度须 ≥ ${constraints.minHeight}px（当前 ${height}px）`;
  }
  if (constraints.maxWidth != null && width > constraints.maxWidth) {
    return `视频宽度须 ≤ ${constraints.maxWidth}px（当前 ${width}px）`;
  }
  if (constraints.maxHeight != null && height > constraints.maxHeight) {
    return `视频高度须 ≤ ${constraints.maxHeight}px（当前 ${height}px）`;
  }
  return null;
}
