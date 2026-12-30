import { useRef } from "react";
import { ChevronDown } from "lucide-react";
import { useScrollHint } from "../../hooks/useScrollHint";

/**
 * 内滚面板底栏上的「↓ 下面还有 模型 · 参数」——状态感知：面板还能往下滚才出现，滚到底自动消失；
 * 文案按当前看不见的段落（SectionLabel 的 data-section-title）动态拼，点一下向下翻 0.8 屏。
 * 放在 `[data-scroll-panel]` 内、`[data-scroll-panel-foot]` 里使用；不在面板里时什么都不渲染。
 */
export function ScrollMoreHint({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { canScrollDown, hiddenSections, scrollDown } = useScrollHint(ref);
  return (
    <div ref={ref} className={`flex justify-center ${className}`}>
      {canScrollDown && (
        <button
          type="button"
          onClick={scrollDown}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-2xs text-fg-subtle transition-colors duration-instant hover:bg-surface-2 hover:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          <ChevronDown size={11} strokeWidth={1.75} aria-hidden="true" />
          {hiddenSections.length > 0 ? `下面还有 ${hiddenSections.join(" · ")}` : "下面还有内容"}
        </button>
      )}
    </div>
  );
}
