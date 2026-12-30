import type { PromptTemplate } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";

export const ALL_TAG = "全部";
export const PROMPT_SAVE_MINIMUM = 50;
export const PROMPT_SAVE_MAXIMUM = 32000; // 同后端 schemas/prompt_template.py _PROMPT_MAX
export type DrawerTab = "style" | "mine";

export function applyTemplateText(
  t: Pick<PromptTemplate, "prompt" | "negative_prompt">,
): string {
  const neg = t.negative_prompt?.trim();
  return neg ? `${t.prompt}\n\n负面提示：${neg}` : t.prompt;
}

export function canSaveDraft(draft: string): boolean {
  const len = countUnicodeCodePoints(draft.trim());
  return len > PROMPT_SAVE_MINIMUM && len <= PROMPT_SAVE_MAXIMUM;
}

export function categoryTags(templates: PromptTemplate[]): string[] {
  const set = new Set<string>();
  for (const t of templates) for (const tag of t.tags) set.add(tag);
  return [...set];
}

/** 多选标签筛选：空 = 全部；否则取并集（模板含任一选中标签即匹配）。 */
export function matchesTags(t: PromptTemplate, activeTags: string[]): boolean {
  return activeTags.length === 0 || activeTags.some((tag) => t.tags.includes(tag));
}

export function ownerLabel(t: PromptTemplate): string {
  return t.is_mine ? "我创建的模板" : `公开模板 · ${t.owner_name}`;
}

/** projectId=null（本期，F9 前）→ 不按项目过滤。F9 落地传当前页项目 → 全部项目/匹配可见。 */
function projectVisible(t: PromptTemplate, projectId: string | null): boolean {
  if (projectId === null) return true;
  if (t.project_id === null) return true; // 全部项目恒可见
  return t.project_id === projectId;
}

export function visibleInTab(
  t: PromptTemplate,
  tab: DrawerTab,
  opts: { projectId: string | null },
): boolean {
  if (!projectVisible(t, opts.projectId)) return false;
  return tab === "mine" ? t.is_mine : t.visibility === "public";
}
