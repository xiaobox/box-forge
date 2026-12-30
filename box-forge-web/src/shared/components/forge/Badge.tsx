import type { HTMLAttributes } from "react";
import { cx } from "./utils";

export type BadgeVariant =
  | "neutral"
  | "forge"
  | "spark"
  | "success"
  | "warning"
  | "error"
  | "info";

interface Props extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: "border-fg-subtle/25 bg-surface-3 text-fg-muted",
  forge: "border-ember-500/40 bg-ember-500/15 text-ember-text",
  spark: "border-spark-500/40 bg-spark-500/15 text-spark-text",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  error: "border-error/30 bg-error/10 text-error",
  info: "border-info/30 bg-info/10 text-info",
};

export function Badge({ variant = "neutral", className, children, ...rest }: Props) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide",
        variantClasses[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}
