import { useEffect, useRef, useState } from "react";
import { ForgeShimmer } from "../../../shared/loading";
import type { DiscoverStats } from "../types";
import { AnimatedNumber } from "./AnimatedNumber";

interface Props {
  stats: DiscoverStats | undefined;
  isLoading: boolean;
  isError: boolean;
}

const FLASH_DURATION_MS = 800;

interface StatChipProps {
  label: string;
  value: number;
}

/**
 * 单个 stats chip。value 变化时给整个 chip 加 `stats-chip-flash` class
 * 触发 ember 瞬态高亮 + 微抬,与内部 odometer 数字滚动同步,800ms 后归位。
 */
function StatChip({ label, value }: StatChipProps) {
  const [flashing, setFlashing] = useState(false);
  const prevValueRef = useRef(value);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (prevValueRef.current === value) return;
    prevValueRef.current = value;

    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setFlashing(true);
    timeoutRef.current = setTimeout(() => {
      setFlashing(false);
      timeoutRef.current = null;
    }, FLASH_DURATION_MS);

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, [value]);

  return (
    <span
      data-testid={`stats-chip-${label}`}
      className={
        "relative inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-xs" +
        (flashing ? " stats-chip-flash" : "")
      }
    >
      <span className="text-fg-subtle">{label}</span>
      <span className="font-medium tabular-nums text-fg">
        <AnimatedNumber value={value} />
      </span>
    </span>
  );
}

export function DiscoverStatsChips({ stats, isLoading, isError }: Props) {
  if (isError) return null;

  if (isLoading) {
    return (
      <div className="hidden items-center gap-2 sm:flex">
        {[0, 1, 2, 3].map((i) => (
          <ForgeShimmer
            key={i}
            data-testid="stats-shimmer"
            className="h-7 w-16 rounded-md"
          />
        ))}
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="hidden items-center gap-2 sm:flex">
      <StatChip label="可见" value={stats.total} />
      <StatChip label="图" value={stats.image_count} />
      <StatChip label="视频" value={stats.video_count} />
      <StatChip label="数字人" value={stats.digital_human_count} />
    </div>
  );
}
