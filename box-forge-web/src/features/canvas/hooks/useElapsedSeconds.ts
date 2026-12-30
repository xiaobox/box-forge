import { useEffect, useState } from "react";

/** 从 startedAt 起每秒累加的秒数（与生成页 useGenerationProgress 同一写法；服务端时钟略快时钳到 ≥ 0）。 */
export function useElapsedSeconds(startedAt: string | null): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!startedAt) return;
    const start = new Date(startedAt).getTime();
    const tick = () => setElapsed(Math.max(0, Math.round((Date.now() - start) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return startedAt ? elapsed : 0;
}
