import { Search } from "lucide-react";
import { forwardRef } from "react";
import type { HTMLAttributes, InputHTMLAttributes } from "react";
import { cx } from "./utils";

export function FieldGroup({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("flex flex-col gap-5", className)} {...rest}>
      {children}
    </div>
  );
}

interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  invalid?: boolean;
}

export function Field({ invalid, className, children, ...rest }: FieldProps) {
  return (
    <div
      data-invalid={invalid ? "" : undefined}
      className={cx("flex flex-col gap-1.5", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

interface FieldLabelProps extends HTMLAttributes<HTMLElement> {
  as?: "label" | "span";
  htmlFor?: string;
}

export function FieldLabel({
  as: Comp = "label",
  className,
  children,
  ...rest
}: FieldLabelProps) {
  return (
    <Comp className={cx("text-sm font-medium text-fg", className)} {...rest}>
      {children}
    </Comp>
  );
}

export function FieldDescription({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cx("text-xs leading-relaxed text-fg-subtle", className)} {...rest}>
      {children}
    </p>
  );
}

export function FieldError({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  if (!children) return null;
  return (
    <p role="alert" className={cx("text-xs text-error", className)} {...rest}>
      {children}
    </p>
  );
}

interface SearchInputProps extends InputHTMLAttributes<HTMLInputElement> {
  iconClassName?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  ({ className, iconClassName, ...rest }, ref) => (
    <div className={cx("relative inline-flex w-full items-center", rest.disabled && "opacity-60")}>
      <Search
        size={15}
        strokeWidth={1.75}
        aria-hidden
        className={cx(
          "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle",
          iconClassName,
        )}
      />
      <input
        ref={ref}
        type="search"
        className={cx(
          "w-full rounded-md border border-border-strong bg-surface-2 py-2 pl-9 pr-3 text-sm text-fg placeholder:text-fg-subtle transition-colors focus:border-ember-500 focus:outline-none focus:ring-2 focus:ring-ember-500/20 disabled:cursor-not-allowed disabled:opacity-60",
          className,
        )}
        {...rest}
      />
    </div>
  ),
);
SearchInput.displayName = "SearchInput";
