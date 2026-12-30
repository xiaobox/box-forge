import type { ModelInfo } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";

/** 反向提示词是否超过模型合同上限；不支持反向提示词的模型恒为 false。
 *  PromptForm 的提交锁与 VideoNegativePrompt 的展示态共用同一条规则。 */
export function negativePromptOverLimit(model: ModelInfo | undefined, text: string): boolean {
  if (model?.supports_negative_prompt !== true) return false;
  const max = model.negative_prompt_max_length ?? 0;
  return countUnicodeCodePoints(text.trim()) > max;
}
