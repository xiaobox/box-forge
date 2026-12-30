import { useId } from "react";
import { Textarea } from "../../components/forge";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import { negativePromptOverLimit } from "../lib/negativePrompt";
import type { VideoParamsProps } from "./VideoParamChips";

/** 反向提示词：只在 supports_negative_prompt 的模型出现；上限来自模型合同。 */
export function VideoNegativePrompt({ model, value, onChange, variant }: VideoParamsProps) {
  const autoId = useId();
  if (model.supports_negative_prompt !== true) return null;
  const max = model.negative_prompt_max_length ?? 0;
  const length = countUnicodeCodePoints(value.negativePrompt.trim());
  const over = negativePromptOverLimit(model, value.negativePrompt);
  const inputId = variant === "compact" ? autoId : "negative-prompt";
  const field = (
    <div className="relative">
      <Textarea
        compact={variant === "compact"}
        id={inputId}
        value={value.negativePrompt}
        onChange={(e) => onChange({ ...value, negativePrompt: e.target.value })}
        placeholder="例如：模糊、变形、低质量、文字水印、字幕"
        rows={2}
        style={{ minHeight: 60 }}
        aria-invalid={over || undefined}
        className={over ? "border-error focus:border-error focus:ring-error/20" : ""}
      />
      <div
        className={
          "pointer-events-none absolute bottom-2 right-3 select-none text-[10px] tabular " +
          (over ? "text-error" : "text-fg-subtle/80")
        }
      >
        {length}/{max}
      </div>
    </div>
  );

  if (variant === "compact") {
    return (
      <div className="flex flex-col gap-1.5" data-params-variant="compact">
        <label htmlFor={inputId} className="text-xs font-medium text-fg-muted">
          反向提示词
          <span className="ml-1 text-2xs font-normal text-fg-subtle">不希望出现的元素，可留空</span>
        </label>
        {field}
      </div>
    );
  }
  return (
    <div className="mt-4 flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="flex items-baseline gap-1.5 text-[12px] font-medium text-fg-muted"
      >
        反向提示词
        <span className="text-2xs font-normal text-fg-subtle">
          · negative prompt — 不希望出现的元素，模型会主动避开（可留空）
        </span>
      </label>
      {field}
    </div>
  );
}
