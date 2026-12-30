/**
 * Form section header — 可选编号 + 分隔线 + 段落标签。t2i / t2v PromptForm 用编号串成步骤；
 * 单段落场景（如模型权限页）省略 index，避免出现孤零零的「①」。
 */
export function SectionLabel({ index, label }: { index?: string; label: string }) {
  // data-section-title 给内滚面板的「下面还有 模型 · 参数」提示读（useScrollHint）：只取「·」前的中文标题，
  // 再去掉括注——数字人的「角色表现（选填 · 建议留空）」否则会拼出「下面还有 角色表现（选填」。
  const sectionTitle = label.split(" · ")[0].replace(/[（(].*$/, "");
  return (
    <div className="flex items-center gap-2" data-section-title={sectionTitle}>
      {index ? (
        <span className="font-mono text-[10px] tabular text-fg-subtle">
          {index}
        </span>
      ) : null}
      <span className="h-px flex-1 bg-border" />
      <span className="text-2xs font-semibold uppercase tracking-[0.14em] text-fg-subtle">
        {label}
      </span>
    </div>
  );
}
