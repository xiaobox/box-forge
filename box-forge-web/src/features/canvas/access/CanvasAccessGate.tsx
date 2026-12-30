import { Workflow } from "lucide-react";
import { Link, Outlet } from "react-router-dom";
import { BoxMascot } from "../../../shared/loading";
import { useAuthStore, type User } from "../../auth/store";

/**
 * /canvas/* 的布局路由闸门（spec §5.6 / §9.1）。导航入口已按 canvas_enabled 隐藏，这里挡深链；
 * 字段缺省（旧的本地登录态，/me 同步前）先放行，接口以 403 兜底。与 growth BatchAccessGate 同策略。
 */
export function CanvasAccessGate() {
  const user = useAuthStore((s) => s.user);
  if (user?.canvas_enabled === false) return <CanvasLocked user={user} />;
  return <Outlet />;
}

interface LockedCopy {
  title: string;
  body: string[];
}

/** 有效准入来自统一评估，不能仅由团队归属推断未开放的原因。 */
function lockedCopy(user: User): LockedCopy {
  if (user.role === "system_admin") {
    return { title: "画布还没有开放", body: ["请在「管理中心 → 功能管理」中检查画布的平台开放状态。"] };
  }
  return {
    title: "你暂时还不能使用画布",
    body: [
      "画布把素材、文字和生成步骤连成一条流程，按顺序一键生成。",
      "请联系系统管理员在「管理中心 → 功能管理」中检查画布的开放状态与开通来源。",
    ],
  };
}

function CanvasLocked({ user }: { user: User }) {
  const copy = lockedCopy(user);
  return (
    <div className="mx-auto max-w-[2160px] px-4 py-16 sm:px-8 xl:px-12">
      <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center gap-6 rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 px-6 py-16 text-center">
        <BoxMascot size={56} />
        <span className="inline-flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
          <Workflow size={12} strokeWidth={1.75} className="text-ember-text" />
          画布
        </span>
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg">{copy.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-fg-muted">
            {copy.body.map((line, i) => (
              <span key={line}>
                {i > 0 && <br />}
                {line}
              </span>
            ))}
          </p>
        </div>
        <Link to="/discover" className="text-sm font-medium text-ember-text underline-offset-4 hover:underline">
          先去发现页看看
        </Link>
      </div>
    </div>
  );
}
