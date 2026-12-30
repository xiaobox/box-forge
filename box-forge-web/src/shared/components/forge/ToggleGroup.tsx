import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "./utils";

export interface ToggleOption<TValue extends string> {
  value: TValue;
  label: ReactNode;
  Icon?: LucideIcon;
  count?: ReactNode;
  disabled?: boolean;
  title?: string;
}

interface Props<TValue extends string> {
  value: TValue;
  onValueChange: (value: TValue) => void;
  options: Array<ToggleOption<TValue>>;
  ariaLabel: string;
  className?: string;
  itemClassName?: string;
  size?: "xs" | "sm";
  /** Stretch to fill container width with equal-width items. */
  fullWidth?: boolean;
  /**
   * "solid"（默认）：药丸容器包裹紧贴的分段，适合单行少量选项。
   * "wrap"：去掉容器，独立 chips 在 flex-wrap 里自然换行，适合多选项筛选（语种 / 情绪等），
   * 多行时不会挤成一个大药丸血块。
   * "filter"：固定宽高、全量换行显示的筛选 chips，适合弹窗/工具栏里的多项过滤。
   */
  variant?: "solid" | "wrap" | "filter";
}

const sizeClasses = {
  xs: "px-3.5 py-1.5 text-xs",
  sm: "px-3.5 py-1.5 text-sm",
};

export function ToggleGroup<TValue extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  className,
  itemClassName,
  size = "xs",
  fullWidth = false,
  variant = "solid",
}: Props<TValue>) {
  const isFilter = variant === "filter";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cx(
        isFilter
          ? "flex flex-wrap gap-2"
          : variant === "wrap"
            ? "flex flex-wrap items-center gap-1.5"
            : "inline-flex flex-wrap items-center gap-0.5 rounded-full bg-surface-2/60 p-1 ring-1 ring-fg/[0.06]",
        fullWidth && "w-full",
        className,
      )}
    >
      {options.map(({ value: optionValue, label, Icon, count, disabled, title }) => {
        const active = optionValue === value;
        return (
          <button
            key={optionValue}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            title={title}
            onClick={() => onValueChange(optionValue)}
            className={cx(
              "inline-flex items-center gap-1.5 rounded-full font-medium tracking-[-0.005em] transition-[background-color,border-color,color,box-shadow] duration-short focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-not-allowed disabled:opacity-50",
              isFilter
                ? "h-7 w-20 justify-center border px-2.5 text-2xs"
                : sizeClasses[size],
              fullWidth && "flex-1 justify-center",
              isFilter
                ? active
                  ? "border-ember-500 bg-ember-500 text-fg-on-ember shadow-[0_4px_14px_-6px_rgb(var(--ember-500-rgb)/0.55),0_0_0_1px_rgb(var(--ember-500-rgb)/0.35)]"
                  : "border-border/75 bg-surface-2/55 text-fg-muted hover:border-border-strong hover:bg-surface-3/60 hover:text-fg"
                : active
                  ? "bg-ember-500 text-fg-on-ember shadow-[0_4px_14px_-6px_rgb(var(--ember-500-rgb)/0.55),0_0_0_1px_rgb(var(--ember-500-rgb)/0.35)]"
                  : "text-fg-muted hover:bg-surface-3/60 hover:text-fg",
              itemClassName,
            )}
          >
            {Icon && <Icon size={13} strokeWidth={2} />}
            <span className={isFilter ? "truncate" : undefined}>{label}</span>
            {count !== undefined && (
              <span className={active ? "text-fg-on-ember/75" : "text-fg-subtle"}>
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
