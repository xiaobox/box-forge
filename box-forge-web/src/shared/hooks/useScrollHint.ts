import { useCallback, useEffect, useState, type RefObject } from "react";

export interface ScrollHintState {
  /** 面板还能往下滚（scrollTop + clientHeight < scrollHeight）。 */
  canScrollDown: boolean;
  /** 被底栏压住及其以下、当前看不见的段落标题（按 DOM 顺序），来自 `[data-section-title]`。 */
  hiddenSections: readonly string[];
}

const EMPTY: ScrollHintState = { canScrollDown: false, hiddenSections: [] };
const PANEL = "[data-scroll-panel]";
const FOOT = "[data-scroll-panel-foot]";
const SECTION = "[data-section-title]";

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * 内滚面板的「下面还有…」状态（NN/g「完整性错觉」对策：只在真的还有内容时提示，滚到底自动消失）。
 * 锚点向上找最近的 `[data-scroll-panel]` 当滚动容器；若锚点在 `[data-scroll-panel-foot]`（底部常驻栏）里，
 * 被栏压住的段落也算看不见。不在面板里（如 `< lg` 页面滚动的堆叠布局）保持默认值。
 * 初始计算走 rAF、后续靠 scroll / resize / ResizeObserver，不在 effect 里同步 setState。
 */
export function useScrollHint(anchorRef: RefObject<HTMLElement | null>): ScrollHintState & { scrollDown: () => void } {
  const [state, setState] = useState<ScrollHintState>(EMPTY);

  useEffect(() => {
    const anchor = anchorRef.current;
    const panel = anchor?.closest<HTMLElement>(PANEL);
    if (!anchor || !panel) return;
    const compute = () => {
      const canScrollDown = panel.scrollTop + panel.clientHeight < panel.scrollHeight - 1;
      let hidden: string[] = [];
      if (canScrollDown) {
        const foot = anchor.closest<HTMLElement>(FOOT);
        const limit = foot ? foot.getBoundingClientRect().top : panel.getBoundingClientRect().bottom;
        hidden = Array.from(panel.querySelectorAll<HTMLElement>(SECTION))
          .filter((el) => el.getBoundingClientRect().top >= limit)
          .map((el) => el.dataset.sectionTitle ?? "")
          .filter(Boolean);
      }
      setState((prev) =>
        prev.canScrollDown === canScrollDown && sameList(prev.hiddenSections, hidden)
          ? prev
          : { canScrollDown, hiddenSections: hidden },
      );
    };
    const raf = window.requestAnimationFrame(compute);
    panel.addEventListener("scroll", compute, { passive: true });
    window.addEventListener("resize", compute);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(compute) : null;
    ro?.observe(panel);
    for (const child of Array.from(panel.children)) ro?.observe(child);
    return () => {
      window.cancelAnimationFrame(raf);
      panel.removeEventListener("scroll", compute);
      window.removeEventListener("resize", compute);
      ro?.disconnect();
    };
  }, [anchorRef]);

  const scrollDown = useCallback(() => {
    const panel = anchorRef.current?.closest<HTMLElement>(PANEL);
    // 原生 smooth scroll 自动尊重 prefers-reduced-motion（同 BackToTop）。
    panel?.scrollBy({ top: Math.round(panel.clientHeight * 0.8), behavior: "smooth" });
  }, [anchorRef]);

  return { ...state, scrollDown };
}
