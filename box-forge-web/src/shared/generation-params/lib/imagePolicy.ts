import type { ModelInfo } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";

export function imageSizeError(model: ModelInfo, value: unknown): string | null {
  const policy = model.image_size_policy;
  if (!policy) return null;
  if (value === "auto" && model.supported_params.size?.includes("auto")) return null;
  if (typeof value !== "string") return "请填写宽×高，例如 1024x1024";
  if (policy.presets.includes(value)) return null;
  if (value.length > 2 * String(policy.max_pixels).length + 1) return "请填写宽×高，例如 1024x1024";
  const match = /^([1-9][0-9]*)([x*])([1-9][0-9]*)$/.exec(value);
  if (!match || !(policy.dimension_separators ?? ["x"]).includes(match[2])) return "请填写宽×高，例如 1024x1024";
  const width = Number(match[1]), height = Number(match[3]);
  const area = width * height, ratio = width / height;
  if (!Number.isSafeInteger(area) || width <= 0 || height <= 0 || area < policy.min_pixels || area > policy.max_pixels) return `总像素需要在 ${policy.min_pixels.toLocaleString()}–${policy.max_pixels.toLocaleString()} 之间`;
  if ((policy.min_aspect_ratio != null && ratio < policy.min_aspect_ratio) || (policy.max_aspect_ratio != null && ratio > policy.max_aspect_ratio)) return "宽高比例超出这个模型的允许范围";
  return null;
}

export function imageModeError(model: ModelInfo, params: Record<string, unknown>, hasReferences = false): string | null {
  if (model.supported_params.prompt_extend_mode && params.prompt_extend_mode === "agent" && (model.allows_image_only === true || hasReferences)) return "参考图生成不支持智能规划，请选择直接扩写";
  return null;
}

export function imageFreeParam(model: ModelInfo, key: string, value: unknown): boolean {
  return (key === "size" && !!model.image_size_policy && imageSizeError(model, value) === null) ||
    (key === "negative_prompt" && model.capability === "image" && model.supports_negative_prompt === true && typeof value === "string");
}

export function imageParamsError(model: ModelInfo, params: Record<string, unknown>, hasReferences = false): string | null {
  if (model.image_size_policy && "size" in params) {
    const error = imageSizeError(model, params.size);
    if (error) return error;
  }
  const mode = imageModeError(model, params, hasReferences);
  if (mode) return mode;
  if (model.supports_negative_prompt && "negative_prompt" in params && typeof params.negative_prompt !== "string") return "反向提示词需要填写文字";
  if (model.supports_negative_prompt && typeof params.negative_prompt === "string" && countUnicodeCodePoints(params.negative_prompt) > model.negative_prompt_max_length) return "反向提示词超过长度上限";
  return null;
}
