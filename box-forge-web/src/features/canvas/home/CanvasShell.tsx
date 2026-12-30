import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject, type TransitionEvent } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { cx } from "../../../shared/components/forge/utils";
import { useSidebarCollapsed } from "../hooks/useSidebarCollapsed";
import { CanvasSidebar } from "./CanvasSidebar";

export interface CanvasShellContext {
  /** 侧栏没有常驻显示：收起了，或窗口窄于 lg（侧栏只能以抽屉打开）。页面据此显示「展开侧栏」。 */
  sidebarCollapsed: boolean;
  /** 收起过渡还在播：页面先不显示「展开侧栏」，播完再露出（同一时刻只露一个开合按钮）。 */
  sidebarClosing?: boolean;
  /** 宽屏时展开常驻侧栏，窄屏时打开侧栏抽屉。传入按钮的点击事件：键盘按下的开合交接焦点时显示焦点环，鼠标点的不显示。 */
  expandSidebar: (event?: MouseEvent) => void;
  /** 页面挂到自己的「展开侧栏」上：用「收起侧栏」收起后焦点落到这里。 */
  expandButtonRef?: RefObject<HTMLButtonElement | null>;
}

/** 与 Tailwind 的 lg 断点一致（64rem）：到这个宽度侧栏常驻，以下改成抽屉。 */
const WIDE_QUERY = "(min-width: 64rem)";

function subscribeWide(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const mql = window.matchMedia(WIDE_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** 读不到媒体查询时按宽屏算（侧栏常驻，与原来一致）。 */
function readWide(): boolean {
  return typeof window.matchMedia !== "function" || window.matchMedia(WIDE_QUERY).matches;
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * 开合后把焦点交给同一格里的另一个按钮。键盘（回车 / 空格）按下按钮产生的 click 没有点击次数（detail = 0），
 * 这时显示焦点环；鼠标点的照样交过去但不显示（浏览器沿用上一个焦点的焦点环状态，得明确说）。
 * from：按下的那个按钮。交之前焦点若已被用户移到别处（不在它上面、也不在页面最外层），就不抢回来。
 */
type FocusHandOff = { visible: boolean; from: Element | null } | null;

function handOffFrom(event?: MouseEvent): FocusHandOff {
  return { visible: (event?.detail ?? 0) === 0, from: event?.currentTarget instanceof Element ? event.currentTarget : null };
}

function focusStillOnToggle(pending: NonNullable<FocusHandOff>): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active === pending.from;
}

/** 开合过渡 180ms；过渡结束事件没来（被系统关掉等）时最多再等这么久就收尾（卸下侧栏、交焦点）。 */
const EXIT_FALLBACK_MS = 260;

const drawerOverlayClass =
  "fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0";

const drawerContentClass =
  "fixed inset-y-0 left-0 z-50 flex w-64 border-r border-border bg-surface shadow-elev-3 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left";

/**
 * 画布模块外壳：顶栏下锁视口高，左侧侧栏 + 右侧首页 / 编辑页（PRD §5.3 图 2：编辑页保留侧栏）。AppShell 已有 <main>，这里不再套。
 * 宽屏开合时侧栏所在的槽位宽度 180ms 过渡，右侧内容区随之平滑变宽；侧栏本身固定 256 宽，收起途中被槽位裁切、文字不挤压，播完才卸下。
 * 窗口窄于 lg 时侧栏不常驻，改成左侧抽屉（内容与常驻侧栏相同）：Esc、点遮罩或跳到别的页面（换了地址）都会关掉。
 */
export function CanvasShell() {
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  // 正在开合：收起途中侧栏还挂着播过渡（读屏不读、不能操作），展开途中「收起侧栏」还没完全露出
  const [moving, setMoving] = useState<"closing" | "opening" | null>(null);
  const closing = moving === "closing";
  useEffect(() => {
    if (!moving) return;
    const timer = window.setTimeout(() => setMoving(null), EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [moving]);
  const onSlotTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) setMoving(null);
  };
  // 用一个按钮开合后，焦点交给同一格里的另一个按钮（收起后「展开侧栏」、展开后「收起侧栏」）
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const collapseButtonRef = useRef<HTMLButtonElement>(null);
  const handOff = useRef<FocusHandOff>(null);
  useEffect(() => {
    const pending = handOff.current;
    // 开合都等过渡播完、另一个按钮露出来再交
    if (!pending || moving) return;
    handOff.current = null;
    if (!focusStillOnToggle(pending)) return;
    // 不让浏览器为了露出按钮去滚动侧栏槽位
    (collapsed ? expandButtonRef : collapseButtonRef).current?.focus({ preventScroll: true, focusVisible: pending.visible });
  }, [collapsed, moving]);
  // 减少动态效果时没有过渡：直接切换、立即交焦点
  const startMoving = (next: "closing" | "opening") => setMoving(prefersReducedMotion() ? null : next);
  const collapse = (event: MouseEvent) => {
    handOff.current = handOffFrom(event);
    startMoving("closing");
    setCollapsed(true);
  };
  // 抽屉不是由 Radix 的 Trigger 打开的，关上时默认无处可回：只有点「收起侧栏」或按 Esc 关上才交回「展开侧栏」，
  // 在抽屉里点画布跳走（换了地址自动关上）不交
  const drawerHandOff = useRef<FocusHandOff>(null);
  const wide = useSyncExternalStore(subscribeWide, readWide);
  const location = useLocation();
  // 抽屉记下在哪个地址打开：跳到画布（地址变了）自动算关上，不用另外监听跳转
  const [drawerAt, setDrawerAt] = useState<string | null>(null);
  if (wide && drawerAt !== null) setDrawerAt(null);
  const drawerOpen = !wide && drawerAt === location.key;
  const context: CanvasShellContext = {
    sidebarCollapsed: collapsed || !wide,
    sidebarClosing: wide && closing,
    expandSidebar: (event) => {
      if (!wide) return setDrawerAt(location.key);
      handOff.current = handOffFrom(event);
      startMoving("opening");
      setCollapsed(false);
    },
    expandButtonRef,
  };
  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-0 bg-bg">
      {wide && (
        <div
          data-canvas-sidebar-slot
          aria-hidden={collapsed || undefined}
          inert={collapsed}
          onTransitionEnd={onSlotTransitionEnd}
          className={cx(
            "flex shrink-0 overflow-hidden transition-[width] duration-short ease-move motion-reduce:transition-none",
            collapsed ? "w-0" : "w-64",
          )}
        >
          {(!collapsed || closing) && <CanvasSidebar onCollapse={collapse} collapseButtonRef={collapseButtonRef} />}
        </div>
      )}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Outlet context={context} />
      </div>
      <DialogPrimitive.Root open={drawerOpen} onOpenChange={(open) => !open && setDrawerAt(null)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className={drawerOverlayClass} />
          <DialogPrimitive.Content
            className={drawerContentClass}
            aria-describedby={undefined}
            // Radix 在捕获阶段先收到 Esc：正在改名时只让输入框自己取消改名，不连抽屉一起关
            onEscapeKeyDown={(event) => {
              if (event.target instanceof Element && event.target.closest("[data-canvas-rename]")) event.preventDefault();
              else drawerHandOff.current = { visible: true, from: null };
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const pending = drawerHandOff.current;
              drawerHandOff.current = null;
              if (pending) expandButtonRef.current?.focus({ focusVisible: pending.visible });
            }}
          >
            <DialogPrimitive.Title className="sr-only">画布侧栏</DialogPrimitive.Title>
            <CanvasSidebar
              variant="drawer"
              onCollapse={(event) => {
                drawerHandOff.current = handOffFrom(event);
                setDrawerAt(null);
              }}
            />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
