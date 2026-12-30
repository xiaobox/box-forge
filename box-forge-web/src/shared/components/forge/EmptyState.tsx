import type { ReactNode } from "react";
import { cx } from "./utils";

interface Props {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  testId?: string;
}

export function EmptyState({ icon, title, description, action, className, testId }: Props) {
  return (
    <div
      data-testid={testId}
      className={cx(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 px-6 py-16 text-center",
        className,
      )}
    >
      {icon && (
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-surface-2 text-ember-text">
          {icon}
        </div>
      )}
      <div>
        <p className="font-display text-lg font-bold tracking-tight text-fg">{title}</p>
        {description && <p className="mt-1.5 text-sm text-fg-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
