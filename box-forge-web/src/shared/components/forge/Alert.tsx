import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

type AlertVariant = "neutral" | "forge" | "success" | "warning" | "error" | "info";

interface Props extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  icon?: ReactNode;
  heading?: ReactNode;
}

const variantClasses: Record<AlertVariant, string> = {
  neutral: "border-border bg-surface-2 text-fg-muted",
  forge: "border-ember-500/25 bg-ember-500/[0.07] text-ember-text",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  error: "border-error/30 bg-error/[0.08] text-error",
  info: "border-info/30 bg-info/10 text-info",
};

export function Alert({
  variant = "neutral",
  icon,
  heading,
  className,
  children,
  ...rest
}: Props) {
  return (
    <div
      className={cx(
        "rounded-md border px-3 py-2 text-sm leading-relaxed",
        Boolean(icon) && "flex items-start gap-2.5",
        variantClasses[variant],
        className,
      )}
      {...rest}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">
        {heading && <p className="font-semibold">{heading}</p>}
        {children}
      </div>
    </div>
  );
}
