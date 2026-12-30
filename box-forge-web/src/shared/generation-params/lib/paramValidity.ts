import type { ModelInfo, ModelParamValue } from "../../../lib/types";
import { imageFreeParam, imageModeError } from "./imagePolicy";

/** 参数值是不是 JSON 标量（字符串 / 数字 / 布尔）。画布节点里的脏值可能是 null、对象等，非标量永远不合法、也不能拿去查中文标签。 */
export function isScalarParamValue(value: unknown): value is ModelParamValue {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

/** 取值在不在选项里：按字符串比较（与 ParamChipGroup 的选中判断、deriveDefaultParams 同口径）。 */
export function isAllowedParamValue(options: readonly ModelParamValue[], value: unknown): boolean {
  if (!isScalarParamValue(value)) return false;
  return options.some((option) => String(option) === String(value));
}

/**
 * 节点参数里当前模型不支持的取值（spec §6.4「保留仍合法的参数值、标出不合法的」）：只看模型声明的键，
 * 缺的键不算（显示与提交都按默认补）、选项为空的键不算（fillParams 已丢掉），按 supported_params 的顺序列出。
 * 后端运行前检查的 param_invalid 同口径（app/canvas/params.py::invalid_param_keys）。
 */
export function invalidParamKeys(model: ModelInfo, params: Record<string, unknown>): string[] {
  return Object.entries(model.supported_params)
    .filter(([key, options]) => options.length > 0 && key in params && (!isAllowedParamValue(options, params[key]) && !imageFreeParam(model, key, params[key]) || key === "prompt_extend_mode" && !!imageModeError(model, params)))
    .map(([key]) => key);
}

/**
 * 一组参数 chip 的显示值与是否不合法。是否不合法只看传入的 invalidKeys（invalidParamKeys 的结果，这里不另算）：
 * 不合法时交出节点里存的原值——警示芯片显示它、选项都不高亮（原值可能是 null 等非标量，ParamChipGroup 只按字符串
 * 比较、非标量不查标签）；合法时缺的键按 fallback 补显示。
 */
export function paramChipState(
  params: Record<string, unknown>,
  key: string,
  invalidKeys: readonly string[],
  fallback: ModelParamValue,
): { value: ModelParamValue; invalid: boolean } {
  const invalid = invalidKeys.includes(key);
  return { value: (invalid ? params[key] : (params[key] ?? fallback)) as ModelParamValue, invalid };
}
