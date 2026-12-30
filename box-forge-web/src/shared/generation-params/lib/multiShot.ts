import type { MultiPromptRow } from "../../../lib/types";

/** 多镜头硬约束（Kling-O3 文档 §3.1 + 2026-05-26 实证，见原 useT2VForm 注释）。生成页、画布、请求组装共用。 */
export const MULTI_SHOT_MIN = 1;
export const MULTI_SHOT_MAX = 6;
export const MULTI_SHOT_PROMPT_MAX = 512;

/** 新建一条分镜行。id 仅前端列表 key 用(删中间行不错位),提交 multi_prompt 时剥离。 */
export function makeShotRow(init?: Partial<Omit<MultiPromptRow, "id">>): MultiPromptRow {
  return { id: crypto.randomUUID(), prompt: "", duration: 5, ...init };
}
