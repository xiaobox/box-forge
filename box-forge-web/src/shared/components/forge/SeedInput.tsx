import { useId } from "react";

import { Input } from "./Input";
import { FieldError } from "./Form";
import {
  getSeedValidationError,
  resolveSeedBounds,
  sanitizeSeedInput,
} from "../../../lib/seed";

interface Props {
  value: string;
  onChange: (value: string) => void;
  min?: string | null;
  max?: string | null;
  /** page = 生成页（左侧 w-20 标签列）；compact = 画布浮层（标签上置、输入框 36px 高）。 */
  variant?: "page" | "compact";
}

export function SeedInput({ value, onChange, min, max, variant = "page" }: Props) {
  const id = useId();
  const bounds = resolveSeedBounds(min, max);
  const error = getSeedValidationError(value, bounds.min, bounds.max);
  const inputId = `${id}-seed`;
  const descriptionId = `${id}-seed-description`;
  const errorId = `${id}-seed-error`;
  const compact = variant === "compact";

  const input = (
    <Input
      id={inputId}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      pattern="[0-9]*"
      value={value}
      onChange={(event) => onChange(sanitizeSeedInput(event.target.value, bounds.max))}
      placeholder="输入整数，复现相同结果"
      aria-invalid={error ? true : undefined}
      aria-describedby={`${descriptionId}${error ? ` ${errorId}` : ""}`}
      className={error ? "border-error focus:border-error focus:ring-error/20" : ""}
      dense={compact}
    />
  );

  if (compact) {
    return (
      <div className="flex flex-col gap-1.5" data-param-variant="compact">
        <label htmlFor={inputId} className="text-xs font-medium text-fg-muted">
          随机种子
          <span id={descriptionId} className="ml-1 text-2xs font-normal text-fg-subtle">
            留空则每次随机
          </span>
        </label>
        {input}
        {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div className="w-20 shrink-0 pt-1.5">
        <label htmlFor={inputId} className="text-sm font-medium text-fg">
          随机种子
        </label>
        <p id={descriptionId} className="mt-0.5 text-2xs leading-tight text-fg-subtle">
          留空则每次随机
        </p>
      </div>
      <div className="w-full max-w-[420px]">
        {input}
        {error ? (
          <FieldError id={errorId} className="mt-1.5">
            {error}
          </FieldError>
        ) : (
          <p className="mt-1.5 text-2xs text-fg-subtle">
            可填 {BigInt(bounds.min).toLocaleString("en-US")}–
            {BigInt(bounds.max).toLocaleString("en-US")}
          </p>
        )}
      </div>
    </div>
  );
}
