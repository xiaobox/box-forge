import type { LucideIcon } from "lucide-react";

interface Props {
  icon: LucideIcon;
  label: string;
  /** 可选计数：渲染为「· N」，三组标签（一级 / 二级 / 成员）统一带计数。 */
  count?: number;
}

/**
 * 团队页统一标签（eyebrow）：图标 + 大写字距标签 +（可选）计数。
 * 一级团队选择器、二级团队 rail 头、成员列头共用同一视觉，保证层级标注一致。
 */
export function TeamLabel({ icon: Icon, label, count }: Props) {
  return (
    <span className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">
      <Icon size={12} strokeWidth={2} aria-hidden />
      <span>{label}</span>
      {count !== undefined && (
        <span className="tabular-nums font-medium normal-case tracking-normal text-fg-muted">
          · {count}
        </span>
      )}
    </span>
  );
}
