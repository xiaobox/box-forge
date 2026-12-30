import { Check } from "lucide-react";
import { forwardRef } from "react";
import type { InputHTMLAttributes } from "react";
import { cx } from "./utils";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {}

export const Checkbox = forwardRef<HTMLInputElement, Props>(
  ({ className, checked, disabled, ...rest }, ref) => (
    <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        className={cx(
          "peer h-4 w-4 appearance-none rounded border border-border-strong bg-surface-2 transition-colors checked:border-ember-500 checked:bg-ember-500 focus:outline-none focus:ring-2 focus:ring-ember-500/30 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...rest}
      />
      <Check
        aria-hidden
        size={12}
        strokeWidth={3}
        className="pointer-events-none absolute text-fg-on-ember opacity-0 transition-opacity peer-checked:opacity-100"
      />
    </span>
  ),
);
Checkbox.displayName = "Checkbox";
