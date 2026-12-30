import type { ReactNode } from "react";
import { cx } from "../../../shared/components/forge/utils";

export interface GuidedChipsRowProps {
  /** count 为 null 时（后端按样本估算排序）不渲染数字。 */
  keywords: { keyword: string; count: number | null }[];
  tags: { tag: string; axis: string; count: number | null }[];
  onPickKeyword: (kw: string) => void;
  onPickTag: (tag: string, axis: string) => void;
  /** 段控（KindSegmented）等右对齐内容，随行渲染在最右。 */
  rightSlot?: ReactNode;
}

/**
 * 「顺藤摸瓜」推荐词行（样稿方案 A）：虚线 chip = 自由关键词（点了直接进搜索词），
 * 实线 chip = 受控词表标签（点了加进标签筛选）。内容随当前结果实时变化。
 *
 * 行结构不随 chip 有无变化：搜索/筛选切换的占位期 facets 清空、或结果本身没有推荐词时，
 * 仍渲染同一条 flex 行（chips 区留空），rightSlot 恒在 ml-auto 容器里——否则段控会在
 * 占位期跳到行左端再跳回（2026-09-03 用户实测反馈）。「无 chip 也无 rightSlot」才返回 null。
 */
export function GuidedChipsRow({
  keywords,
  tags,
  onPickKeyword,
  onPickTag,
  rightSlot,
}: GuidedChipsRowProps) {
  const hasChips = keywords.length > 0 || tags.length > 0;
  if (!hasChips && !rightSlot) {
    return null;
  }

  return (
    <div data-testid="guided-chips" className="flex items-start gap-3">
      {/* h-7 + overflow-hidden 把 chips 钉死单行——chip 多到会换行时,溢出的第二行
          被裁掉而不是把 rightSlot（KindSegmented）挤瘦;flex-1 让这块占满剩余宽度,
          rightSlot 靠 ml-auto + flex-none 恒守住自己的天然宽度不被压缩。 */}
      <div className="flex h-7 min-w-0 flex-1 flex-wrap items-center gap-1.5 overflow-hidden">
        {hasChips && (
          <span className="mr-1 shrink-0 whitespace-nowrap font-mono text-2xs tracking-[0.12em] text-fg-subtle">
            顺藤摸瓜
          </span>
        )}
        {keywords.map((k) => (
          <button
            key={`kw:${k.keyword}`}
            type="button"
            aria-label={`搜索 ${k.keyword}`}
            onClick={() => onPickKeyword(k.keyword)}
            className={cx(
              "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-dashed border-border-strong px-2.5 text-sm text-fg-muted transition-colors duration-instant hover:border-ember-500/50 hover:text-ember-text",
            )}
          >
            <span>{k.keyword}</span>
            {k.count != null && (
              <span className="font-mono text-2xs tabular-nums text-fg-subtle">{k.count}</span>
            )}
          </button>
        ))}
        {tags.map((t) => (
          <button
            key={`tag:${t.axis}:${t.tag}`}
            type="button"
            aria-label={`加标签 ${t.tag}`}
            onClick={() => onPickTag(t.tag, t.axis)}
            className={cx(
              "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border-strong px-2.5 text-sm text-fg-muted transition-colors duration-instant hover:border-ember-500/50 hover:text-ember-text",
            )}
          >
            <span>{t.tag}</span>
            {t.count != null && (
              <span className="font-mono text-2xs tabular-nums text-fg-subtle">{t.count}</span>
            )}
          </button>
        ))}
      </div>
      {rightSlot && <div className="ml-auto flex-none whitespace-nowrap">{rightSlot}</div>}
    </div>
  );
}
