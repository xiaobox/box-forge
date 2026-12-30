import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AudioLines, FileText, Image as ImageIcon, Film, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { listModels, modelsQueryKey } from "../../features/text-to-image/api";
import { useAvailableCapabilities } from "../../features/auth/useAvailableCapabilities";
import { useAuthStore } from "../../features/auth/store";
import type { ModelCapability } from "../../lib/types";
import { BoxMascot } from "../loading";

interface Props {
  capability: ModelCapability;
  children: ReactNode;
}

const COPY: Record<ModelCapability, { icon: LucideIcon; label: string }> = {
  image: { icon: ImageIcon, label: "图片生成" },
  video: { icon: Film, label: "视频生成" },
  digital_human: { icon: UserRound, label: "数字人" },
  audio: { icon: AudioLines, label: "语音生成" },
  text: { icon: FileText, label: "文本生成" },
};

/**
 * 生成页深链兜底闸门（F7）。AppShell 已按可用能力类型隐藏导航入口，但用户仍可能
 * 收藏 / 手敲 URL 直达 /t2i、/t2v、/avatar。本闸门据 `useAvailableCapabilities()`
 * （真源是按团队策略过滤后的 /models）判断当前用户能否使用该能力：
 *   - system_admin / team_admin 旁路全集（ADR-4）——直接放行
 *   - 模型列表尚未到达 / 加载失败 → 不抢先弹空态（放行或占位，避免误锁）
 *   - 能力可用 → 渲染生成页
 *   - 能力不可用 → 友好空态：无团队提示联系管理员、有团队提示该能力暂未开放
 */
export function GenerationAccessGate({ capability, children }: Props) {
  const user = useAuthStore((s) => s.user);
  const available = useAvailableCapabilities();
  // 共用当前用户的 models 缓存（useAvailableCapabilities 已订阅同一 key），这里只读加载态，
  // 用于区分「列表还没到」与「列表已到但该能力不可用」，避免空态闪烁。
  const { isLoading, isError } = useQuery({
    queryKey: modelsQueryKey(user),
    queryFn: listModels,
    enabled: !!user,
  });

  // admin / team_admin 消费侧拥有全部能力（ADR-4），不经团队策略闸门。
  if (user && (user.role === "system_admin" || user.role === "team_admin")) {
    return <>{children}</>;
  }

  if (available.has(capability)) {
    return <>{children}</>;
  }

  // 数据加载失败时放行，由生成页自身的错误处理接管——不把用户锁在空态里。
  if (isError) {
    return <>{children}</>;
  }

  // 列表还没到达（首次加载且无缓存）：渲染中性占位，等数据落定再判定。
  if (isLoading) {
    return (
      <div className="mx-auto max-w-[2160px] px-4 py-16 sm:px-8 xl:px-12">
        <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-5 text-center">
          <BoxMascot size={48} />
          <p className="text-sm text-fg-muted">正在准备工坊…</p>
        </div>
      </div>
    );
  }

  const hasTeam = !!user?.secondary_team_id;
  const { icon: Icon, label } = COPY[capability];

  return (
    <div className="relative isolate">
      <div className="mx-auto max-w-[2160px] px-4 py-16 sm:px-8 xl:px-12">
        <div className="relative mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center gap-7 overflow-hidden rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 px-6 py-16 text-center backdrop-blur-md">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 anvil-grain opacity-30"
            style={{ backgroundColor: "transparent" }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                "radial-gradient(ellipse 50% 60% at 50% 35%, rgba(99,115,255,0.09), transparent 70%)",
            }}
          />

          <div className="relative flex flex-col items-center gap-6">
            <BoxMascot size={56} />

            <span className="inline-flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
              <Icon size={12} strokeWidth={1.75} className="text-ember-text" />
              {label}
            </span>

            {hasTeam ? (
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
                  你的团队暂未开放这项能力
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  如需开通，请联系管理员调整团队的可用范围。
                </p>
              </div>
            ) : (
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
                  你还未被分配团队
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  分配团队后即可开始锻造。可先去看看大家的作品。
                </p>
              </div>
            )}

            <Link
              to="/discover"
              className="inline-flex items-center rounded-lg border border-border bg-surface/60 px-4 py-2 text-sm font-medium text-fg-muted transition-colors duration-instant hover:border-ember-500/40 hover:bg-surface-2 hover:text-fg"
            >
              去发现页逛逛
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
