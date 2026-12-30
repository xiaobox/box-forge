import { forwardRef } from "react";
import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";

const baseClasses =
  "bg-surface-2 border border-border-strong rounded-sm font-sans w-full" +
  " text-fg placeholder:text-fg-subtle placeholder:italic" +
  " focus:outline-none focus:ring-2 focus:ring-ember-500/20 focus:border-ember-500" +
  " disabled:opacity-50 disabled:cursor-not-allowed" +
  " transition-[border-color,box-shadow] duration-short ease-move";

// 尺寸单独拆出：padding / text 是互斥的 Tailwind 冲突类，附加到 className 里不会按
// 书写顺序生效（谁在生成的 stylesheet 里靠后谁赢）。放在 base 之外由 prop 选，才可靠。
const inputSizeClasses = {
  md: "px-4 py-3 text-base",
  sm: "px-3 py-2 text-sm",
  dense: "h-9 px-3 text-sm",
} as const;

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** true = 紧凑尺寸（px-3 py-2 text-sm），用于高级参数等密集区；默认 md。 */
  compact?: boolean;
  /** true = 画布浮层的紧凑控件（固定 36px 高，与紧凑下拉等高）；优先于 compact。 */
  dense?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className = "", compact = false, dense = false, ...rest }, ref) => (
    <input
      ref={ref}
      className={[baseClasses, inputSizeClasses[dense ? "dense" : compact ? "sm" : "md"], className]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    />
  ),
);

Input.displayName = "Input";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** true = 紧凑尺寸（px-3 py-2 text-sm），用于画布浮层等密集区；默认 md。 */
  compact?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = "", compact = false, style, ...rest }, ref) => (
    <textarea
      ref={ref}
      className={[baseClasses, inputSizeClasses[compact ? "sm" : "md"], "resize-y", className]
        .filter(Boolean)
        .join(" ")}
      style={{ minHeight: 80, ...style }}
      {...rest}
    />
  ),
);

Textarea.displayName = "Textarea";
