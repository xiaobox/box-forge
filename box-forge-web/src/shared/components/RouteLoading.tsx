/**
 * 路由 chunk 异步加载占位。
 *
 * - 用在 React.lazy 化路由的 <Suspense fallback>
 * - 默认场景:chunk 已缓存命中,渲染 < 16ms 不会被看见
 * - 冷启或慢网:出现 200-800ms 的极简 ember halo,匹配 forge motif,不闪白
 *
 * 故意做得很轻量:不引入 spinner / progress / 文案变化 —— 路由切换不应该比真业务
 * loading 更显眼,否则用户会觉得"页面卡了一下"。
 */
export function RouteLoading() {
  return (
    <div
      className="relative flex min-h-[60vh] w-full items-center justify-center bg-bg"
      role="status"
      aria-live="polite"
      aria-label="加载中"
    >
      <span
        aria-hidden
        className="block h-2.5 w-2.5 rounded-full bg-ember-500"
        style={{
          animation: "route-loading-pulse 1.2s ease-in-out infinite",
          boxShadow: "0 0 12px 2px rgb(var(--ember-500-rgb)/0.45)",
        }}
      />
      <style>{`
        @keyframes route-loading-pulse {
          0%, 100% { opacity: 0.35; transform: scale(0.85); }
          50%      { opacity: 1;    transform: scale(1.15); }
        }
      `}</style>
    </div>
  );
}
