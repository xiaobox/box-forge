import { useEffect, useState, type RefObject } from "react";
import { ArrowUp } from "lucide-react";

interface Props {
  /** 滚动超过这个 px 阈值后才显示按钮。默认 600 (~ 1 屏多) */
  threshold?: number;
  /**
   * 认哪个滚动容器（工作台布局里内滚的作品流列）。传了就同时看它和 window——`< lg` 堆叠布局下
   * 这列不是滚动容器、页面才是，仍按 window 显示；点击两者都滚回 0。不传 = 只看 window（Discover / Library）。
   */
  scrollRootRef?: RefObject<HTMLElement | null>;
}

/**
 * 右下角浮动「回到顶部」圆形按钮:滚 > threshold 时渐显,点击 smooth 滚到 0。
 * 浏览器原生 smooth scroll 会自动尊重 prefers-reduced-motion (变成 instant)。
 * 与 Library 的 FloatingActionBar(底部居中) 不冲突 —— 不同水平位置。
 */
export function BackToTop({ threshold = 600, scrollRootRef }: Props) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const root = scrollRootRef?.current ?? null;
    const onScroll = () => {
      setVisible(Math.max(window.scrollY, root?.scrollTop ?? 0) > threshold);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    root?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      root?.removeEventListener("scroll", onScroll);
    };
  }, [threshold, scrollRootRef]);

  const scrollToTop = () => {
    scrollRootRef?.current?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label="回到顶部"
      title="回到顶部"
      tabIndex={visible ? 0 : -1}
      aria-hidden={visible ? undefined : true}
      className={
        "fixed bottom-6 right-6 z-30 inline-flex h-11 w-11 items-center justify-center " +
        "rounded-full bg-bg/85 text-fg-muted ring-1 ring-fg/[0.08] backdrop-blur-md " +
        "shadow-elev-2 transition-[opacity,transform,color,background-color,box-shadow] duration-medium ease-move " +
        "hover:-translate-y-0.5 hover:bg-bg/95 hover:text-ember-text hover:ring-ember-500/30 hover:shadow-glow-ember " +
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50 " +
        (visible
          ? "pointer-events-auto translate-y-0 opacity-100"
          : "pointer-events-none translate-y-2 opacity-0")
      }
    >
      <ArrowUp size={18} strokeWidth={1.85} />
    </button>
  );
}
