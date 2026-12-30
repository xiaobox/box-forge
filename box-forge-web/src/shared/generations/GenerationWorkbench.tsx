import { useRef, type ReactNode } from "react";
import { BackToTop } from "../components/forge";

export interface GenerationWorkbenchProps {
  /** 页头带：左图标 + eyebrow + h1 + 右侧一句提示。tone 决定图标底色（图片页 ember，其余 spark）。 */
  header: {
    icon: ReactNode;
    eyebrow: string;
    title: string;
    hint?: ReactNode;
    tone?: "ember" | "spark";
  };
  /** 左列内容（表单）。列本身带 data-scroll-panel + forge-scroll-thin + lg 内滚。 */
  form: ReactNode;
  /** 右列内容（GenerationFeed）。列本身带 forge-scroll-thin + lg 内滚，并把 ref 交给 BackToTop。 */
  feed: ReactNode;
  /** BackToTop 阈值，默认 400（滚出炉台）。 */
  backToTopThreshold?: number;
}

/** 生成页工作台布局（接口约定「Page layouts → 工作页」）。`GenerationAccessGate` 由页面自己包（capability 每页不同）。 */
export function GenerationWorkbench({ header, form, feed, backToTopThreshold = 400 }: GenerationWorkbenchProps) {
  const feedScrollRef = useRef<HTMLDivElement>(null);
  const toneClass =
    header.tone === "ember" ? "bg-ember-500/15 text-ember-text" : "bg-spark-500/15 text-spark-500";

  return (
    /* lg+ 工作台布局：页面在顶栏下锁视口高，左表单列 / 右作品流列各自内滚，没有页面级滚动条
       （sticky 表单列比视口高时底部只有页面滚到右栏尽头才露出，作品流一长 CTA 就够不着；lg 以下仍是页面滚动的上下堆叠）。 */
    <div className="relative isolate lg:flex lg:h-[calc(100vh-4rem)] lg:flex-col">
      {/* Sub-hero header */}
      <div className="bg-bg/40 shadow-header-hairline backdrop-blur-sm">
        <div className="mx-auto flex max-w-[2160px] items-center gap-4 px-4 py-7 sm:px-8 xl:px-12">
          <span className={`flex h-10 w-10 items-center justify-center rounded-md ${toneClass}`}>
            {header.icon}
          </span>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
              {header.eyebrow}
            </p>
            <h1 className="font-display text-xl font-bold tracking-tight text-fg">
              {header.title}
            </h1>
          </div>
          {header.hint != null && (
            <span className="ml-auto hidden text-xs text-fg-muted sm:inline">
              {header.hint}
            </span>
          )}
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-[2160px] grid-cols-1 gap-8 px-4 py-10 sm:px-8 lg:min-h-0 lg:flex-1 lg:grid-cols-[420px_1fr] lg:grid-rows-[minmax(0,1fr)] lg:gap-10 lg:py-6 xl:px-12">
        {/* Left: form */}
        {/* -mx-3 px-3 给输入框 focus ring 留出不被 overflow 裁的余量；CTA 栏钉在这个面板的底部（见 GenerationCtaBar data-cta-bar）。
            relative：绝对定位的后代——如 Radix Select 隐藏的原生 select——以最近的定位祖先为包含块；列不定位就逃出 overflow 裁剪，把文档撑出滚动条。 overflow-x-hidden：装饰探出（成组卡叠层 translate 24px 超出 -mx-3 的 12px 余量 4px）
            不能变成横向滚动条；左列滚动条 forge-scroll-quiet 悬停 / 聚焦才显示——表单列已有「下面还有…」提示兜底，
            右列才是页面唯一常显的主滚动面，避免两根竖条并排。 */}
        <div data-scroll-panel className="relative forge-scroll-thin forge-scroll-quiet lg:-mx-3 lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:px-3">
          {form}
        </div>

        {/* Right: 本人作品流。出炉记录的无限滚动 sentinel 不用传 rootRef——IntersectionObserver 以视口为 root 时
            会按滚动祖先裁剪交叉区，列内滚到底才触发续拉。
            relative 理由同左列：绝对定位的后代以最近的定位祖先为包含块，列不定位就逃出 overflow 裁剪撑出页面滚动条。 */}
        <div ref={feedScrollRef} className="relative forge-scroll-thin min-h-[60vh] lg:-mx-3 lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:px-3">
          {feed}
        </div>
      </div>
      {/* 右列无限滚动：滚过炉台（~400px）浮出回到顶部，认的是这列而不是 window。 */}
      <BackToTop scrollRootRef={feedScrollRef} threshold={backToTopThreshold} />
    </div>
  );
}
