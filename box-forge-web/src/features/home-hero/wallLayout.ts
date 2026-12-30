import type { DiscoverItem } from "../discover/types";

/** 墙体成立的最低作品数:低于它整面墙退化为静态熔炉渐变底(新装/空库 hero 不空白)。 */
export const WALL_MIN_ITEMS = 8;

/** 每列目标张数(复制一倍之前):列内容必须高过 86vh 的 hero 视口,
 *  translateY(-50%) 的无缝 loop 才不会在位移末端露出空底。 */
export const WALL_TARGET_PER_COLUMN = 6;

/** 一次取 40 张(feed 单页上限 48 之内):5 列 × 6 张起步,余量吸收比例参差。 */
export const WALL_POOL_SIZE = 40;

/** 墙是纯装饰层,只走预览链:card(900 WebP)→ thumb(400)。
 *  绝不退 display_url —— 几十张原图会把首页带宽烧穿。 */
export function wallStillSrc(
  item: Pick<DiscoverItem, "card_preview_url" | "thumbnail_url">,
): string | null {
  return item.card_preview_url ?? item.thumbnail_url ?? null;
}

export function hasWallStill(
  item: Pick<DiscoverItem, "card_preview_url" | "thumbnail_url">,
): boolean {
  return wallStillSrc(item) !== null;
}

/** 把作品 round-robin 分进 cols 列;不足 cols×perCol 时从头回绕补齐
 *  (装饰层允许重复出现,回绕保证每列都够长、loop 不露底)。
 *  作品总量 < WALL_MIN_ITEMS 时返回 [] —— 调用方据此降级为静态渐变底。 */
export function distributeWallColumns<T>(
  items: T[],
  cols: number,
  perCol: number = WALL_TARGET_PER_COLUMN,
): T[][] {
  if (cols <= 0 || items.length < WALL_MIN_ITEMS) return [];
  const total = Math.max(items.length, cols * perCol);
  const buckets: T[][] = Array.from({ length: cols }, () => []);
  for (let i = 0; i < total; i++) {
    buckets[i % cols].push(items[i % items.length]);
  }
  return buckets;
}

/** 各列周期错开(60-120s 档),让墙呈现非机械的「整体在烧」节奏;
 *  顺序刻意非单调:相邻列速度差肉眼可辨,不出现从左到右的梯度感。 */
const DRIFT_DURATIONS_S = [96, 72, 118, 84, 108] as const;

/** 移动端(≤3 列)放慢:小屏视野里同样的线速度显得更急,降速保「缓慢漂移」观感。 */
const NARROW_SLOWDOWN = 1.35;

export interface WallColumnDrift {
  /** 偶数列向上、奇数列向下 —— 相邻列反向是「熔炉对流」的核心视觉。 */
  direction: "up" | "down";
  durationS: number;
}

export function wallColumnDrift(
  colIndex: number,
  totalCols: number,
): WallColumnDrift {
  const base = DRIFT_DURATIONS_S[colIndex % DRIFT_DURATIONS_S.length];
  return {
    direction: colIndex % 2 === 0 ? "up" : "down",
    durationS: totalCols <= 3 ? Math.round(base * NARROW_SLOWDOWN) : base,
  };
}
