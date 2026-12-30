import type { ButtonHTMLAttributes } from "react";
import { cx } from "./utils";

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "role" | "onChange"> {
  checked: boolean;
  /** 三态父级开关的「部分」态：半填轨道 + 居中 knob，视觉区别于全开/全关。 */
  indeterminate?: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  size?: "sm" | "md";
}

export function Switch({
  checked,
  indeterminate = false,
  onCheckedChange,
  label,
  size = "md",
  disabled,
  className,
  ...rest
}: Props) {
  const track = size === "md" ? "h-5 w-9" : "h-4 w-7";
  const knob = size === "md" ? "h-3.5 w-3.5" : "h-3 w-3";
  const shift = indeterminate
    ? size === "md"
      ? "translate-x-2"
      : "translate-x-1.5"
    : size === "md"
      ? checked
        ? "translate-x-4"
        : "translate-x-0.5"
      : checked
        ? "translate-x-3"
        : "translate-x-0.5";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={indeterminate ? "mixed" : checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cx(
        "relative inline-flex shrink-0 items-center rounded-full transition-colors duration-short ease-move focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
        track,
        disabled
          ? "cursor-not-allowed bg-surface-3/60"
          : indeterminate
            ? "bg-ember-500/45 shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.25)]"
            : checked
              ? "bg-ember-500 shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.35)]"
              : "bg-surface-3 ring-1 ring-fg/[0.08] hover:bg-surface-3/80",
        className,
      )}
      {...rest}
    >
      <span
        className={cx(
          "inline-block transform rounded-full bg-[rgb(var(--switch-knob-rgb))] shadow-elev-1 transition-transform duration-short ease-move",
          knob,
          shift,
          // 红色轨道(开/部分)对比足够无需描边；灰轨道(关)给 knob 一道细 ring 提升浅色面上的可见性。
          checked || indeterminate ? "" : "ring-1 ring-fg/[0.10]",
        )}
      />
    </button>
  );
}
