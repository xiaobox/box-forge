import type { DiscoverItem } from "./types";

const IMAGE_MIN_RATIO = 0.62;
const IMAGE_MAX_RATIO = 1.62;
const VIDEO_MIN_RATIO = 0.68;
const VIDEO_MAX_RATIO = 1.78;
const VIDEO_FALLBACK_RATIO = 16 / 9;
const IMAGE_FALLBACK_RATIO = 1;

export const DISCOVER_SKELETON_ASPECT_RATIOS = [
  3 / 4,
  1,
  4 / 5,
  16 / 10,
  2 / 3,
  5 / 4,
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hasDimensions(item: DiscoverItem): item is DiscoverItem & {
  width: number;
  height: number;
} {
  return (
    typeof item.width === "number" &&
    typeof item.height === "number" &&
    Number.isFinite(item.width) &&
    Number.isFinite(item.height) &&
    item.width > 0 &&
    item.height > 0
  );
}

function roundRatio(value: number): number {
  return Number(value.toFixed(4));
}

function finitePositiveNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function ratioFromPair(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = value.match(/(\d+(?:\.\d+)?)\s*[:x×]\s*(\d+(?:\.\d+)?)/i);
  if (!match) return null;
  const width = finitePositiveNumber(match[1]);
  const height = finitePositiveNumber(match[2]);
  return width && height ? width / height : null;
}

function ratioFromParams(params: DiscoverItem["params"]): number | null {
  if (!params) return null;

  const explicitWidth = finitePositiveNumber(params.width);
  const explicitHeight = finitePositiveNumber(params.height);
  if (explicitWidth && explicitHeight) return explicitWidth / explicitHeight;

  const sizeRatio = ratioFromPair(params.size ?? params.image_size);
  if (sizeRatio) return sizeRatio;

  return ratioFromPair(params.aspect_ratio ?? params.ratio);
}

function rawAspectRatio(item: DiscoverItem): number {
  if (hasDimensions(item)) return item.width / item.height;

  const paramsRatio = ratioFromParams(item.params);
  if (paramsRatio) return paramsRatio;

  return item.kind === "video" ? VIDEO_FALLBACK_RATIO : IMAGE_FALLBACK_RATIO;
}

export function getDiscoverDisplayAspectRatio(item: DiscoverItem): number {
  const raw = rawAspectRatio(item);
  const min = item.kind === "video" ? VIDEO_MIN_RATIO : IMAGE_MIN_RATIO;
  const max = item.kind === "video" ? VIDEO_MAX_RATIO : IMAGE_MAX_RATIO;
  return roundRatio(clamp(raw, min, max));
}

export function getDiscoverCardAspectRatio(item: DiscoverItem): string {
  if (
    item.kind === "video" &&
    !hasDimensions(item) &&
    !ratioFromParams(item.params)
  ) {
    return "16/9";
  }
  return String(getDiscoverDisplayAspectRatio(item));
}

export function getDiscoverColumnHeightRatio(item: DiscoverItem): number {
  return 1 / getDiscoverDisplayAspectRatio(item);
}

export function getDiscoverSkeletonAspectRatio(index: number): string {
  return String(
    DISCOVER_SKELETON_ASPECT_RATIOS[index % DISCOVER_SKELETON_ASPECT_RATIOS.length],
  );
}

function shortestColumn(heights: number[]): number {
  let min = 0;
  for (let i = 1; i < heights.length; i++) if (heights[i] < heights[min]) min = i;
  return min;
}

export interface DiscoverColumnCell {
  item: DiscoverItem;
  idx: number;
}

/** 按当前 items 从头算一遍最短列分桶(纯函数,deterministic)。
 *  Discover 瀑布流与首页灵感墙共用。 */
export function assignDiscoverColumns(
  items: DiscoverItem[],
  cols: number,
): DiscoverColumnCell[][] {
  const buckets: DiscoverColumnCell[][] = Array.from({ length: cols }, () => []);
  const heights = new Array(cols).fill(0);
  items.forEach((item, idx) => {
    const c = shortestColumn(heights);
    buckets[c].push({ item, idx });
    heights[c] += getDiscoverColumnHeightRatio(item);
  });
  return buckets;
}
