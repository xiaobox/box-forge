import { forwardRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./utils";

type Variant = "forge" | "anvil" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "compact";
type IconSize = "sm" | "md";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
  children: ReactNode;
}

const variantClasses: Record<Variant, string> = {
  forge:
    "bg-ember-500 text-fg-on-ember hover:bg-ember-600 hover:shadow-glow-ember heated-edge",
  anvil:
    "bg-surface-2 text-fg border border-border-strong hover:bg-surface-3",
  ghost:
    "bg-transparent text-fg-muted hover:bg-surface-2 hover:text-fg",
  danger:
    "bg-transparent text-error border border-error/30 hover:bg-error/10",
};

const sizeClasses: Record<Size, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-base",
  lg: "h-12 px-6 text-base",
  /** 画布浮层：与紧凑控件（36px）等高。生成页不用。 */
  compact: "h-9 px-3 text-sm",
};

/** Button 的样式真源,供非 <button> 元素(如导航 <Link>)套用同一套变体——
 *  空状态 CTA 等导航语义保留 <a>,视觉走 Button 体系,避免手写 ember 类漂移。 */
export function buttonClassName({
  variant = "anvil",
  size = "md",
  className = "",
}: {
  variant?: Variant;
  size?: Size;
  className?: string;
} = {}): string {
  return [
    "relative inline-flex items-center gap-2 rounded-md font-medium",
    "transition-[background,color,box-shadow,transform] duration-short ease-move",
    "active:scale-[0.98]",
    "disabled:opacity-50 disabled:cursor-not-allowed",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
    variantClasses[variant],
    sizeClasses[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export const Button = forwardRef<HTMLButtonElement, Props>(
  (
    {
      variant = "anvil",
      size = "md",
      loading = false,
      iconLeft,
      iconRight,
      className = "",
      disabled,
      children,
      ...rest
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        disabled={isDisabled}
        className={buttonClassName({ variant, size, className })}
        {...rest}
      >
        {loading ? (
          <span className="forge-dots shrink-0" aria-hidden data-testid="forge-dots">
            <span />
            <span />
            <span />
          </span>
        ) : (
          iconLeft && <span className="shrink-0">{iconLeft}</span>
        )}
        <span>{children}</span>
        {!loading && iconRight && (
          <span className="shrink-0">{iconRight}</span>
        )}
      </button>
    );
  },
);

Button.displayName = "Button";

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Extract<Variant, "ghost" | "anvil" | "danger">;
  size?: IconSize;
  label: string;
  children: ReactNode;
}

const iconVariantClasses: Record<NonNullable<IconButtonProps["variant"]>, string> = {
  ghost: "text-fg-subtle hover:bg-surface-2 hover:text-fg",
  anvil: "border border-border bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg",
  danger: "text-fg-subtle hover:bg-error/10 hover:text-error focus-visible:ring-error/40",
};

const iconSizeClasses: Record<IconSize, string> = {
  sm: "h-7 w-7",
  md: "h-8 w-8",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = "ghost", size = "md", label, children, className = "", ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-instant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-not-allowed disabled:opacity-50",
        iconVariantClasses[variant],
        iconSizeClasses[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  ),
);

IconButton.displayName = "IconButton";
