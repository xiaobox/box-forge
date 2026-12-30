import { useEffect, useState } from "react";

/**
 * 副标题金句轮播索引(原 useHeroCarousel 退役 dots/goTo 后的极简形态):
 * - count<=1:恒 0,不起定时器
 * - prefers-reduced-motion:停在 0(e2e j10 快照依赖此确定性)
 * - 否则每 intervalMs 推进 (index+1)%count
 */
export function useQuoteCycle(count: number, intervalMs = 6000): number {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (count <= 1) return;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const id = setInterval(() => {
      setIndex((p) => (p + 1) % count);
    }, intervalMs);
    return () => clearInterval(id);
  }, [count, intervalMs]);

  return count > 0 ? index % count : 0;
}
