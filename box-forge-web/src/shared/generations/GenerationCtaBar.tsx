import type { ReactNode } from "react";
import { ScrollMoreHint } from "../components/forge";
import { RunningHint } from "../notifications/RunningHint";

interface Props {
  /** 当前在途数 / 上限；count > 0 时在 CTA 下方渲染「N / M 炉在途」+ RunningHint。 */
  inFlight?: { count: number; limit: number };
  children: ReactNode;
}

/** 生成页表单底部常驻栏（接口约定「Page layouts → 工作页」）：表单列在 lg 是内滚面板，
 *  CTA + 在途提示钉在面板底；before 伪元素是 24px 向上渐隐。四页共用；按钮本身由各表单
 *  传入（文案 / disabled 逻辑各异）。 */
export function GenerationCtaBar({ inFlight, children }: Props) {
  return (
    <div
      data-cta-bar
      data-scroll-panel-foot
      className="relative lg:sticky lg:bottom-0 lg:z-10 lg:-mx-1 lg:bg-bg lg:px-1 lg:pt-3 lg:before:pointer-events-none lg:before:absolute lg:before:inset-x-0 lg:before:-top-6 lg:before:h-6 lg:before:bg-gradient-to-t lg:before:from-bg lg:before:to-transparent"
    >
      <ScrollMoreHint className="mb-1.5 hidden lg:flex" />
      {children}
      {inFlight && inFlight.count > 0 && (
        <div className="mt-3 flex flex-col items-center gap-2">
          <p className="text-2xs text-fg-subtle">
            <span className="tabular text-fg">{inFlight.count}</span> / {inFlight.limit} 炉在途
          </p>
          <RunningHint />
        </div>
      )}
    </div>
  );
}
