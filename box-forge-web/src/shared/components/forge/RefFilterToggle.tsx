import { Plus, X } from "lucide-react";

interface Props {
  active: boolean;
  onToggle: () => void;
  /** active 态显示文案（如「显示全部模型」/「显示全部视频模型」）。 */
  activeLabel: string;
  /** inactive 态显示文案（如「只看支持参考图的模型」）。 */
  inactiveLabel: string;
  /** active 态的 hover/title（如「已筛选到…，点击恢复全部」）。 */
  activeTitle: string;
  /** inactive 态的 hover/title（如「只看支持参考图 / 图编辑的模型」）。 */
  inactiveTitle: string;
}

/**
 * Prompt textarea 下方右对齐的「只看支持参考图」过滤 pill。
 * t2i / t2v 共两份完全相同的样式，只有文案不同。
 */
export function RefFilterToggle({
  active,
  onToggle,
  activeLabel,
  inactiveLabel,
  activeTitle,
  inactiveTitle,
}: Props) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-2xs transition-colors duration-instant " +
        (active
          ? "border-transparent bg-ember-500 font-medium text-fg-on-ember shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.35)] hover:bg-ember-500/90"
          : "border-border/70 bg-surface-2/40 text-fg-muted hover:border-ember-500/40 hover:bg-ember-500/[0.08] hover:text-ember-text")
      }
      title={active ? activeTitle : inactiveTitle}
    >
      {active ? (
        <>
          <X size={11} strokeWidth={2} />
          {activeLabel}
        </>
      ) : (
        <>
          <Plus size={11} strokeWidth={2} />
          {inactiveLabel}
        </>
      )}
    </button>
  );
}
