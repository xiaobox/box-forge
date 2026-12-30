import type { ModelParamValue } from "../../../lib/types";
import type { ParamRecord } from "../types";

/** 在 value.params 上改一个键，返回新的 value（受控组件 onChange 的载荷）。 */
export function withParam<V extends { params: ParamRecord }>(value: V, key: string, next: ModelParamValue): V {
  return { ...value, params: { ...value.params, [key]: next } };
}
