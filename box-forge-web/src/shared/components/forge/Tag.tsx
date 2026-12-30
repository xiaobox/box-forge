import type { ReactNode } from "react";

type TagVariant =
  | "neutral"
  | "forge"
  | "spark"
  | "success"
  | "warning"
  | "error"
  | "info";

interface Props {
  variant?: TagVariant;
  children: ReactNode;
}

const variantClasses: Record<TagVariant, string> = {
  neutral: "bg-surface-2 text-fg-muted",
  forge:
    "bg-ember-500/15 text-ember-text border border-ember-500/40",
  spark:
    "bg-spark-500/15 text-spark-text border border-spark-500/40",
  success:
    "bg-success/15 text-success border border-success/40",
  warning:
    "bg-warning/15 text-warning border border-warning/40",
  error:
    "bg-error/15 text-error border border-error/40",
  info:
    "bg-info/15 text-info border border-info/40",
};

export function Tag({ variant = "neutral", children }: Props) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium",
        variantClasses[variant],
      ].join(" ")}
    >
      {children}
    </span>
  );
}
