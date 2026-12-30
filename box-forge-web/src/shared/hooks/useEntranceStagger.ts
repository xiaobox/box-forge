import { useRef } from "react";
import { entranceDelayMs } from "../../lib/entranceStagger";

/**
 * 无限滚动列表的入场 stagger：返回 delayFor(index)。
 *
 * 批次跟踪规则（render 期间更新 ref，幂等，StrictMode 双渲安全）：
 * - 列表增长（翻页 append）→ 新批从上一次的长度起算 delay，旧卡 key 不变不重播；
 * - 列表变短或首个 key 变化（筛选切换 / reshuffle 整体换血）→ 批次重置为 0，
 *   重挂的卡片重新走完整 stagger。
 */
export function useEntranceStagger(
  count: number,
  firstKey?: string,
): (index: number) => number {
  const batchStartRef = useRef(0);
  const prevCountRef = useRef(0);
  const prevFirstKeyRef = useRef(firstKey);

  if (count < prevCountRef.current || firstKey !== prevFirstKeyRef.current) {
    batchStartRef.current = 0;
  } else if (count > prevCountRef.current) {
    batchStartRef.current = prevCountRef.current;
  }
  prevCountRef.current = count;
  prevFirstKeyRef.current = firstKey;

  const batchStart = batchStartRef.current;
  return (index: number) => entranceDelayMs(index, batchStart);
}
