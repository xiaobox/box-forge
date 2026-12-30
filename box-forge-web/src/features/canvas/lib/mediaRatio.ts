const MIN_RATIO = 9 / 16;
const MAX_RATIO = 16 / 9;

/** 按原比例完整显示；极端比例收进 9:16–16:9，留边不裁切。尺寸不知道时按 16:9。 */
export function clampedRatio(width?: number | null, height?: number | null): number {
  if (!width || !height) return MAX_RATIO;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, width / height));
}
