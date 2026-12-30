import type { ModelInfo } from "../../../lib/types";
import { deriveDefaultParams, type ParamRecord } from "../../hooks/generationFormState";
import { normalizeParams } from "./normalizeParams";

/**
 * 画布节点存的参数表单值 → 当前模型适用的参数（spec §6.4 / 第一部分 C1）：
 * 只留 supported_params 里选项非空的键；缺的按 deriveDefaultParams 补（与生成页初始化同一规则）；
 * 已有的键原样保留——不管在不在选项里、是不是标量（界面标出、运行前检查拦下，不静默换掉）；最后过 normalizeParams。
 * 与后端 app/canvas/params.py::fill_params 同语义（以后端为准），前后端对照用例表 params 段守护。
 * 返回 Record<string, unknown>：节点里的脏值可能不是标量；交给参数组件时由调用方按 ParamRecord 传（组件按
 * isAllowedParamValue 把它显示成不合法），不在这里悄悄改成默认值。
 */
export function fillParams(model: ModelInfo, params: Record<string, unknown>): Record<string, unknown> {
  const defaults = deriveDefaultParams(model);
  const out: Record<string, unknown> = {};
  for (const [key, options] of Object.entries(model.supported_params)) {
    if (options.length === 0) continue;
    out[key] = key in params ? params[key] : defaults[key];
  }
  if (model.capability === "image" && model.supports_negative_prompt === true && "negative_prompt" in params) out.negative_prompt = params.negative_prompt;
  // normalizeParams 只按几个已知键的取值做联动（透明背景、样片档位、Vidu 音频），非标量值不会命中，可以放心按 ParamRecord 传
  return normalizeParams(model, out as ParamRecord);
}
