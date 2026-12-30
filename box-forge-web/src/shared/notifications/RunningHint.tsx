import { ArrowRight, Bell, Compass, Sparkles } from "lucide-react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { useNotificationStore } from "./store";
import { requestOsPermission } from "./osNotification";

/**
 * 「不用守着，可以走」提示。挂在生成 running / queued 状态的 loading 区域——
 * 位置要紧跟进度 ring / 工序叙事，是等待态的一等信息，不是垫底脚注。
 *
 * - 主信息：不用守着，可以先去干别的，出炉后铃铛会叫你
 * - 给一个明确的去处「去逛发现」（陈述句不够，得有动作）——仅在路由上下文里渲染，
 *   GenerationCtaBar 等不带 Router 的单测照常
 * - 用户尚未开启桌面通知时附「开桌面通知」：点击请求权限并写入 store；已开启则不显示
 */
export function RunningHint() {
  const osEnabled = useNotificationStore((s) => s.osEnabled);
  const setOsEnabled = useNotificationStore((s) => s.setOsEnabled);
  const inRouter = useInRouterContext();

  async function enable() {
    const r = await requestOsPermission();
    if (r === "granted") setOsEnabled(true);
  }

  return (
    <div className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-full border border-ember-500/25 bg-ember-500/[0.08] px-4 py-2 text-xs">
      <span className="inline-flex items-center gap-1.5 font-medium text-fg">
        <Sparkles size={12} className="text-ember-text" strokeWidth={1.75} />
        不用守着，可以先去干别的 · 出炉后铃铛会叫你
      </span>
      {inRouter && <GoDiscover />}
      {!osEnabled && (
        <button
          type="button"
          onClick={enable}
          className="inline-flex items-center gap-1 text-ember-text transition-colors duration-instant hover:opacity-80"
        >
          <Bell size={11} strokeWidth={1.75} />
          开桌面通知
        </button>
      )}
    </div>
  );
}

function GoDiscover() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate("/discover")}
      className="inline-flex items-center gap-1 text-ember-text transition-colors duration-instant hover:opacity-80"
    >
      <Compass size={11} strokeWidth={1.75} />
      去逛发现
      <ArrowRight size={11} strokeWidth={1.75} />
    </button>
  );
}
