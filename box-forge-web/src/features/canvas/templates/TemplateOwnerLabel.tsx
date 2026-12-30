import { templateOwnerText, type TemplateOwnerFields } from "./templateOwner";

/** 归属（卡片与预览头部共用）：示例是 spark 小标签、系统模版是 ember 小标签（D51），否则是归属人名；都没有时不渲染。 */
export function TemplateOwnerLabel({ template }: { template: TemplateOwnerFields }) {
  const text = templateOwnerText(template);
  if (text === null) return null;
  if (template.is_example) {
    return <span className="shrink-0 rounded-sm bg-spark-500/15 px-1.5 py-0.5 text-2xs font-medium text-spark-text">{text}</span>;
  }
  if (template.is_system) {
    return <span className="shrink-0 rounded-sm bg-ember-500/15 px-1.5 py-0.5 text-2xs font-medium text-ember-text">{text}</span>;
  }
  return <span className="min-w-0 truncate">{text}</span>;
}
