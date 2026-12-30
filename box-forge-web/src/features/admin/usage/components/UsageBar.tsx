interface Props {
  value: number;
  /** 该列全表最大值，决定条形图满格基准。 */
  max: number;
}

/**
 * 时间窗单元格：数字 + CSS 内联条形图（宽度 = 值 / 列最大值）。
 * 纯 CSS 渐变，无图表库（spec §1 YAGNI）。max=0 时归零，不除零。
 * 数字宽度按列最大值位数给（ch + tabular-nums）：同列条形起点对齐，大数不压条。
 */
export function UsageBar({ value, max }: Props) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  const digitCh = Math.max(String(Math.max(value, max)).length, 2);

  return (
    <div className="flex items-center gap-2">
      <span
        className="shrink-0 text-right tabular-nums text-sm font-medium text-fg"
        style={{ minWidth: `${digitCh}ch` }}
      >
        {value}
      </span>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div
          data-testid="usage-bar-fill"
          className="h-full rounded-full bg-gradient-to-r from-ember-500 to-ember-400"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
