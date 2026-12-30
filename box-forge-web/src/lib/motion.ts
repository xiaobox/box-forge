/** prefers-reduced-motion 检查 —— JS 编排（hold 定时器 / 一次性庆祝挂载）用。
 *  CSS keyframes 已由 tokens.css 的全局 media query 短路，这里管的是
 *  「JS 主动制造的等待/动画」要不要整段跳过。 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
