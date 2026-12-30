/** 列表卡片入场 stagger 的 delay 计算（接口约定 Motion：卡片 enter
 *  translateY(8px)→0 + 60ms stagger）。纯函数，配合 .forge-rise（loading.css）
 *  与 useEntranceStagger（shared/hooks）使用。 */

/** 单档间隔，对齐 接口约定「列表 stagger 60ms」。 */
export const ENTRANCE_STEP_MS = 60;

/** 档位上限：批内第 8 张起共用最大 delay，长列表不会越来越慢。 */
export const ENTRANCE_MAX_STEPS = 8;

/**
 * 卡片入场 delay：按批内序号给 0/60/120/… ms，超过 ENTRANCE_MAX_STEPS 档封顶。
 * 无限滚动新增页传 batchStart（该批第一张的全局序号），delay 从该批起算。
 */
export function entranceDelayMs(index: number, batchStart = 0): number {
  const relative = Math.max(0, index - batchStart);
  return Math.min(relative, ENTRANCE_MAX_STEPS - 1) * ENTRANCE_STEP_MS;
}
