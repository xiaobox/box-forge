import type { LeaderboardPeriod } from "../types";

interface Props {
  period: LeaderboardPeriod;
  onChange: (p: LeaderboardPeriod) => void;
}

const OPTIONS: Array<{ value: LeaderboardPeriod; label: string }> = [
  { value: "day", label: "日" },
  { value: "week", label: "周" },
  { value: "month", label: "月" },
];

export function LeaderboardPeriodTabs({ period, onChange }: Props) {
  return (
    <div role="group" aria-label="排行榜周期" className="lb-seg">
      {OPTIONS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === period}
          onClick={() => onChange(value)}
          className={`lb-seg__btn${value === period ? " is-active" : ""}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
