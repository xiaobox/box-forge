import { ForgeShimmer } from "../../../../shared/loading";
import type { UsageMetric, UsagePeriodCount, UsageSummary } from "../types";

interface Props {
  summary: UsageSummary | undefined;
  assetSummary: UsageSummary | undefined;
  metric: UsageMetric;
  isLoading: boolean;
}

const CARDS: Array<{ key: "day" | "week" | "month"; label: string }> = [
  { key: "day", label: "今日" },
  { key: "week", label: "本周" },
  { key: "month", label: "本月" },
];

function BreakdownLine({ count }: {
  count: UsagePeriodCount;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
      <span className="tabular-nums">
        图 <span className="font-medium text-fg">{count.image}</span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="tabular-nums">
        视频 <span className="font-medium text-fg">{count.video}</span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="tabular-nums">
        数字人 <span className="font-medium text-fg">{count.digital_human}</span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="tabular-nums">
        语音 <span className="font-medium text-fg">{count.audio}</span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="tabular-nums">
        文本 <span className="font-medium text-fg">{count.text}</span>
      </span>
    </div>
  );
}

function SummaryCard({ label, count, assetCount, metric, testId }: {
  label: string;
  count: UsagePeriodCount;
  assetCount: UsagePeriodCount;
  metric: UsageMetric;
  testId: string;
}) {
  const primary = metric === "asset" ? assetCount : count;
  const secondary = metric === "asset" ? count : assetCount;
  const primaryUnit = metric === "asset" ? "件" : "次";
  const secondaryLabel = metric === "asset" ? "任务" : "作品";
  const secondaryUnit = metric === "asset" ? "次" : "件";

  return (
    <div
      data-testid={testId}
      className="flex min-h-36 flex-col gap-4 rounded-xl border border-border bg-surface-2 p-5 shadow-elev-1"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-fg-subtle">{label}</span>
        <span className="rounded-full bg-surface-3 px-2 py-0.5 text-xs font-medium tabular-nums text-fg-muted">
          {secondaryLabel} <span className="text-fg">{secondary.total}</span> {secondaryUnit}
        </span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-display text-4xl font-bold tabular-nums text-fg">
          {primary.total}
        </span>
        <span className="text-sm text-fg-muted">{primaryUnit}</span>
      </div>
      <BreakdownLine count={primary} />
    </div>
  );
}

/**
 * 使用统计 summary 卡片：今日 / 本周 / 本月，按当前页面口径展示主数字。
 * loading 用 ForgeShimmer 占位（forge loading 范式，非默认 spinner）。
 */
export function UsageSummaryCards({ summary, assetSummary, metric, isLoading }: Props) {
  if (isLoading || !summary || !assetSummary) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {CARDS.map(({ key }) => (
          <ForgeShimmer
            key={key}
            data-testid="summary-shimmer"
            className="h-36 rounded-xl"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {CARDS.map(({ key, label }) => (
        <SummaryCard
          key={key}
          label={label}
          count={summary[key]}
          assetCount={assetSummary[key]}
          metric={metric}
          testId={`summary-card-${key}`}
        />
      ))}
    </div>
  );
}
