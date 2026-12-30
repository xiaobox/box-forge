import type { ModelInfo, ModelParamValue } from "../../../lib/types";
import { normalizeParams } from "./normalizeParams";
import type { ParamRecord } from "../types";

/** 在 value.params 上改一个键并过一遍 normalizeParams（Seedance 样片/服务等级、Vidu q3-pro
 *  强制开声等联动规则），返回受控组件 onChange 的完整下一个 value。 */
export function setVideoParam<V extends { params: ParamRecord }>(
  model: ModelInfo | undefined,
  value: V,
  key: string,
  next: ModelParamValue,
): V {
  return { ...value, params: normalizeParams(model, { ...value.params, [key]: next }) };
}
