import { PanelLeftOpen } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import { IconButton } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import type { CanvasShellContext } from "./CanvasShell";

/**
 * 首页与编辑页共用的「展开侧栏」，className 给外层定位。同一时刻只露一个开合按钮：
 * - 侧栏常驻时这一格也在，但宽 0、看不见、读屏不读、不能操作；
 * - 这一格自带与后面控件之间的间距（宽 = 按钮 28 + 间距 4），不靠父级的 gap：放在顶栏里时与「返回」同在一个没有间距的组里；
 * - 开合时这一格的宽度与侧栏槽位同时、同节奏过渡（0 ↔ 按钮宽 + 间距），顶栏「返回」等控件只做一次平滑移动，不先跳一个按钮宽；
 * - 收起过渡还在播时按钮先隐藏，播完 180ms 淡入；展开时立即看不见、不能点。
 * 过渡写在外层：按钮自己的变色过渡与这里的宽度 / 透明度过渡互不覆盖。完全显示后不裁切，焦点环不被切掉。
 */
export function ExpandSidebarButton({ className }: { className?: string }) {
  const { sidebarCollapsed, sidebarClosing = false, expandSidebar, expandButtonRef } = useOutletContext<CanvasShellContext>();
  const hidden = !sidebarCollapsed || sidebarClosing;
  return (
    <span
      data-canvas-expand-sidebar
      aria-hidden={!sidebarCollapsed || undefined}
      inert={!sidebarCollapsed}
      className={cx(
        "inline-flex transition-[width,opacity] duration-short ease-move motion-reduce:transition-none",
        sidebarCollapsed ? "w-8" : "w-0",
        hidden && "invisible overflow-hidden opacity-0",
        className,
      )}
    >
      <IconButton ref={expandButtonRef} size="sm" label="展开侧栏" onClick={expandSidebar}>
        <PanelLeftOpen size={15} />
      </IconButton>
    </span>
  );
}
