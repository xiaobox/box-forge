import { useLayoutEffect } from "react";

/**
 * 有东西还在传时，刷新 / 关掉页面前让浏览器先问一句（站内跳转不受影响）。
 * 用 layout effect：与界面同一次提交里挂上 / 摘掉，传完那一刻起就不再拦。
 */
export function useLeaveGuard(active: boolean): void {
  useLayoutEffect(() => {
    if (!active) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // 旧版 Chrome 要设 returnValue 才会弹确认
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active]);
}
