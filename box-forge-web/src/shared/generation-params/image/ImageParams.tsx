import { useId } from "react";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import { imageModeError } from "../lib/imagePolicy";
import { ImageSize } from "./ImageSize";
import type { ModelParamValue } from "../../../lib/types";
import { ParamChipGroup, SeedInput, Textarea } from "../../components/forge";
import { disabledOptionsForT2I } from "../lib/disabledOptions";
import { normalizeParams } from "../lib/normalizeParams";
import { invalidParamKeys, paramChipState } from "../lib/paramValidity";
import type { ImageParamsValue, ParamsComponentProps } from "../types";

/** 画布一次只生成 1 张：张数不在画布里出现（PRD §6.2 / spec §6.3），写回时由画布固定为 1。 */
const CANVAS_HIDDEN_IMAGE_PARAMS: ReadonlySet<string> = new Set(["n"]);

export type ImageParamsProps = ParamsComponentProps<ImageParamsValue> & { scope?: "page" | "canvas"; hasReferences?: boolean };

/** 图片生成参数：每个 supported_params 一组 chip，支持种子的模型带种子输入。
 *  page 形态渲染 Fragment（生成页的「参数」段负责外层）；compact 形态自带容器。 */
export function ImageParams({ model, value, onChange, variant, scope = "page", hasReferences = false }: ImageParamsProps) {
  const negativeId = useId();
  const modeError = imageModeError(model, value.params, hasReferences);
  const invalidKeys = variant === "compact" ? invalidParamKeys(model, value.params) : [];
  const chips = Object.entries(model.supported_params)
    .filter(([k]) => scope !== "canvas" || !CANVAS_HIDDEN_IMAGE_PARAMS.has(k))
    .map(([k, opts]) => {
      if (k === "size" && model.image_size_policy) return <ImageSize key={k} model={model} value={value} onChange={onChange} variant={variant} />;
      const chip = paramChipState(value.params, k, invalidKeys, opts[0]);
      return (
        <ParamChipGroup
          key={k}
          name={k}
          options={opts}
          value={chip.value}
          invalid={chip.invalid}
          onChange={(v) => onChange({ ...value, params: normalizeParams(model, { ...value.params, [k]: v }) })}
          disabledOptions={k === "prompt_extend_mode" && (model.allows_image_only || hasReferences)
            ? [{ value: "agent", reason: "参考图生成不支持智能规划" }]
            : k === "enable_thinking" && value.params.prompt_extend === false
              ? opts.map((option) => ({ value: option, reason: "智能改写关闭时深度思考不生效，已保留设置" }))
              : disabledOptionsForT2I(k, model.model_id, value.params as Record<string, ModelParamValue>)}
          variant={variant}
        />
      );
    });
  const seed =
    model.supports_seed === true ? (
      <SeedInput
        value={value.seed}
        onChange={(next) => onChange({ ...value, seed: next })}
        min={model.seed_min}
        max={model.seed_max}
        variant={variant}
      />
    ) : null;

  const explanation = <>
    {modeError && <p role="alert" className="text-xs text-warning">{modeError}</p>}
    {model.supported_params.enable_thinking && value.params.prompt_extend === false && <p className="text-2xs text-fg-subtle">智能改写关闭时，深度思考不生效，已保留设置。</p>}
  </>;
  const negativeValue = String(value.params.negative_prompt ?? "");
  const negativeOver = countUnicodeCodePoints(negativeValue) > model.negative_prompt_max_length;
  const negative = model.supports_negative_prompt === true ? <div className="flex flex-col gap-1.5">
    <label htmlFor={negativeId} className="text-xs font-medium text-fg-muted">反向提示词</label>
    <Textarea id={negativeId} compact={variant === "compact"} rows={2} style={{ minHeight: 60 }}
      aria-invalid={negativeOver || undefined} value={negativeValue} placeholder="不希望出现的元素，可留空"
      onChange={(e) => onChange({ ...value, params: { ...value.params, negative_prompt: e.target.value } })} />
    {negativeOver && <p role="alert" className="text-2xs text-error">反向提示词超过长度上限（{model.negative_prompt_max_length} 字）</p>}
  </div> : null;
  if (variant === "compact") {
    return (
      <div className="flex flex-col gap-3" data-params-variant="compact">
        {chips}
        {explanation}
        {negative}
        {seed}
      </div>
    );
  }
  return (
    <>
      {chips}
      {explanation}
      {negative}
      {seed}
    </>
  );
}
