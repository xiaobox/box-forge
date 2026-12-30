import type { CSSProperties } from "react";

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  onValueChange: (v: number) => void;
  label?: string;
  valueLabel?: string;
  safeMax?: number; // 超过此值视为激进（warn 态）
  className?: string;
  /** 画布浮层：标签行下间距收紧。 */
  compact?: boolean;
}

export function Slider({
  value, min, max, step = 1, onValueChange, label, valueLabel, safeMax, className, compact,
}: Props) {
  const overSafe = safeMax != null && value > safeMax;
  const range = max - min;
  const fill = range > 0 ? ((value - min) / range) * 100 : 0;
  const clampedFill = Math.min(100, Math.max(0, fill));
  return (
    <div className={className}>
      {(label || valueLabel) && (
        <div className={`flex items-center justify-between ${compact ? "mb-1.5" : "mb-2"}`}>
          {label && <span className="text-xs font-medium text-fg-muted">{label}</span>}
          {valueLabel && (
            <span className={`text-xs font-mono ${overSafe ? "text-warning" : "text-fg"}`}>
              {valueLabel}
            </span>
          )}
        </div>
      )}
      <input
        type="range"
        role="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onValueChange(Number(e.target.value))}
        className="forge-range w-full"
        style={{ "--forge-range-fill": `${clampedFill}%` } as CSSProperties}
        aria-label={label}
        aria-valuenow={value}
      />
    </div>
  );
}
