import { memo } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Info } from "lucide-react";
import {
  getOptionLabel,
  getParamHint,
  getParamLabel,
} from "../../../data/paramLabels";
import type { ModelParamValue } from "../../../lib/types";
import { isScalarParamValue } from "../../generation-params/lib/paramValidity";

/**
 * Option-level disable (e.g. param-value combo that the backend will reject).
 * Renders the chip greyed + un-clickable with a tooltip showing `reason`.
 */
export interface DisabledChipOption {
  value: ModelParamValue;
  /** 中文短句,会进 hover/focus tooltip。例:「上游在 1024×1024 + 高画质下系统性超时」 */
  reason: string;
}

const ORIGINAL_VALUE = "原来的取值";

/** 警示芯片里怎么称呼这个旧值：有中文名（或尺寸、秒数这类可读写法）就用它；查不到时不把原始取值露给用户。 */
function invalidValueLabel(name: string, value: unknown): string {
  if (!isScalarParamValue(value)) return ORIGINAL_VALUE;
  const label = getOptionLabel(name, value);
  return label === String(value) ? ORIGINAL_VALUE : label;
}

interface ChipGroupProps {
  /** Raw API param key (e.g. "n", "size", "quality"). UI translates via paramLabels. */
  name: string;
  options: ModelParamValue[];
  value: ModelParamValue;
  onChange: (v: ModelParamValue) => void;
  /** Options that should render disabled with a tooltip. Backend guard 兜底。 */
  disabledOptions?: ReadonlyArray<DisabledChipOption>;
  /** page = 生成页（左侧 w-20 标签列）；compact = 画布浮层（标签上置、chip 小号、不带 ⓘ）。 */
  variant?: "page" | "compact";
  /** 紧凑形态：当前取值这个模型不支持（调用方按 invalidParamKeys 给出，组件不另算；画布换模型后保留的旧值）。
   *  为真时选项前多一颗警示芯片、参数组（role=group，以参数名命名）aria-invalid；页面形态忽略。 */
  invalid?: boolean;
}

function ParamInfoTooltip({ name, options, selectedRaw }: { name: string; options: ModelParamValue[]; selectedRaw: string }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          aria-label={`查看原始字段名：${name}`}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-fg-subtle/70 outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg-muted focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          <Info size={11} strokeWidth={1.75} />
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="top"
          align="start"
          sideOffset={6}
          className="z-50 max-w-[280px] rounded-md bg-surface-3 px-3 py-2.5 text-2xs leading-relaxed text-fg shadow-elev-3"
        >
          <div className="flex items-center gap-1.5">
            <span className="text-fg-subtle">API 字段</span>
            <code className="rounded bg-bg/60 px-1.5 py-0.5 font-mono text-[10px] text-ember-text">
              {name}
            </code>
          </div>
          <div className="mt-2 text-fg-muted">
            当前：
            <code className="ml-1 font-mono text-[10px] text-fg">
              {selectedRaw}
            </code>
          </div>
          <div className="mt-1.5 text-2xs leading-snug text-fg-subtle">
            可选：
            <span className="ml-0.5 break-all font-mono text-fg-muted">
              {options.map(String).join(" · ")}
            </span>
          </div>
          <Tooltip.Arrow className="fill-surface-3" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function ChipOptions({
  name,
  options,
  value,
  onChange,
  disabledOptions,
  compact,
  invalid,
}: Omit<ChipGroupProps, "variant"> & { compact: boolean }) {
  return (
    <>
      {invalid && (
        <span
          data-invalid-param
          title="这个模型不支持当前取值，请重新选一个"
          className="rounded-full border border-dashed border-warning/60 bg-warning/10 px-2.5 py-1 text-xs text-warning"
        >
          {invalidValueLabel(name, value)} · 这个模型不支持
        </span>
      )}
      {options.map((opt) => {
        const selected = String(opt) === String(value);
        const disabled = disabledOptions?.find(
          (d) => String(d.value) === String(opt),
        );
        const baseClass = compact
          ? "rounded-full px-2.5 py-1 text-xs transition-colors duration-instant ease-move "
          : "rounded-full px-3.5 py-1.5 text-sm transition-colors duration-instant ease-move ";
        // 已选:接口约定 规定的浅染态(bg ember/15 + ember 文字 + /40 边框),
        // 不再 ember 实心 —— 实心红与 forge 主 CTA 抢权重,参数选中是状态不是动作。
        // 文字用 text-ember-text(亮=ember-700/暗=ember-300)语义 token,自动适配主题。
        const stateClass = disabled
          ? "cursor-not-allowed border border-dashed border-fg-subtle/30 bg-surface-2/40 text-fg-subtle/60"
          : selected
            ? "border border-ember-500/40 bg-ember-500/15 font-medium text-ember-text"
            : "border border-transparent bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg";
        const btn = (
          <button
            type="button"
            onClick={disabled ? undefined : () => onChange(opt)}
            disabled={!!disabled}
            aria-disabled={disabled ? "true" : undefined}
            title={disabled ? disabled.reason : undefined}
            className={baseClass + stateClass}
          >
            {getOptionLabel(name, opt)}
          </button>
        );
        if (!disabled) return <span key={String(opt)}>{btn}</span>;
        return (
          <Tooltip.Root key={String(opt)}>
            <Tooltip.Trigger asChild>{btn}</Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="top"
                align="center"
                sideOffset={6}
                className="z-50 max-w-[260px] rounded-md bg-surface-3 px-3 py-2 text-2xs leading-relaxed text-fg shadow-elev-3"
              >
                {disabled.reason}
                <Tooltip.Arrow className="fill-surface-3" />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        );
      })}
    </>
  );
}

/**
 * Renders a horizontal pill-chip selector for a single model parameter. The
 * label and each option's display string are translated via `paramLabels`,
 * but the raw value is preserved on selection so the backend payload stays
 * untouched.
 *
 * A small Info icon next to the friendly label opens a tooltip exposing the
 * underlying API field name and the raw option enum — useful for API users,
 * invisible to the eye when not needed. Page variant only: the canvas popover
 * (compact) has no use for engineering field names.
 */
export const ParamChipGroup = memo(function ParamChipGroup({
  name,
  options,
  value,
  onChange,
  disabledOptions,
  variant = "page",
  invalid: invalidProp = false,
}: ChipGroupProps) {
  const label = getParamLabel(name);
  const hint = getParamHint(name);
  const selectedRaw = String(value);
  const compact = variant === "compact";
  const invalid = compact && invalidProp;
  const info = <ParamInfoTooltip name={name} options={options} selectedRaw={selectedRaw} />;
  const chips = (
    <ChipOptions
      name={name}
      options={options}
      value={value}
      onChange={onChange}
      disabledOptions={disabledOptions}
      compact={compact}
      invalid={invalid}
    />
  );

  if (compact) {
    return (
      <div
        role="group"
        aria-label={label}
        aria-invalid={invalid || undefined}
        className="flex flex-col gap-1.5"
        data-param-variant="compact"
      >
        <div className="flex min-w-0 items-center gap-1">
          <p className="shrink-0 text-xs font-medium text-fg-muted">{label}</p>
          {hint && <p className="truncate text-2xs text-fg-subtle">· {hint}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">{chips}</div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div className="w-20 shrink-0 pt-1.5">
        <div className="flex items-center gap-1">
          <p className="text-sm font-medium text-fg">{label}</p>
          {info}
        </div>
        {hint && (
          <p className="mt-0.5 text-2xs leading-tight text-fg-subtle">
            {hint}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-wrap gap-2">{chips}</div>
    </div>
  );
});
