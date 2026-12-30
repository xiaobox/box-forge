import type { CanvasTemplateListItem } from "../types";

export type TemplateOwnerFields = Pick<CanvasTemplateListItem, "is_system" | "is_example" | "owner">;

/** 归属的文字：示例 / 系统模版 / 归属人名（示例先判断）；都没有（归属人已不在）时为 null，调用方连同分隔点一起不显示。 */
export function templateOwnerText(template: TemplateOwnerFields): string | null {
  if (template.is_example) return "示例";
  if (template.is_system) return "系统模版";
  return template.owner?.name || null;
}
