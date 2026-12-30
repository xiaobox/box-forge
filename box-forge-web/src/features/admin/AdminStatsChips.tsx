import {
  Boxes,
  Building2,
  FolderKanban,
  Network,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Skeleton } from "../../shared/components/forge";
import type { AdminStats } from "../../lib/types";

interface Props {
  stats: AdminStats | undefined;
  isLoading: boolean;
  isError: boolean;
}

interface StatDef {
  label: string;
  value: number;
  Icon: LucideIcon;
}

/**
 * KPI rail 单元格：单行紧凑构图——[ember 小图标 + 副标 label + 数字] 横排，
 * 体量收敛到与顶栏标题协调（不再是抢戏的大数字双行卡）。
 * DOM 顺序 label→value 让 testid 文本拼成「项目4」与既有断言对齐。
 */
function StatCell({ label, value, Icon }: StatDef) {
  return (
    <div
      data-testid={`admin-stat-${label}`}
      className="group flex items-center gap-1.5 px-3 py-1.5 transition-colors first:rounded-l-lg last:rounded-r-lg hover:bg-surface-3/40"
    >
      <Icon
        size={13}
        strokeWidth={1.75}
        aria-hidden
        className="text-ember-text/70 transition-colors group-hover:text-ember-text"
      />
      <span className="text-2xs font-medium text-fg-subtle">{label}</span>
      <span className="font-display text-sm font-semibold leading-none tabular-nums text-fg">
        {value.toLocaleString()}
      </span>
    </div>
  );
}

/**
 * 管理中心顶栏概览 KPI rail：项目 / 一级团队 / 二级团队 / 用户 / 模型。
 * 单条带 hairline 分隔的磨砂面板（替代早期 5 个零散灰色 pill），数字主角化 +
 * ember 描边图标呼应 forge motif 与侧栏图标语汇。
 * 仅 system_admin 渲染（端点 system_admin 守卫）。error / 无数据时静默不渲染，
 * 不阻塞 header。
 */
export function AdminStatsChips({ stats, isLoading, isError }: Props) {
  if (isError) return null;

  if (isLoading) {
    return (
      <div
        className="hidden items-center gap-1 rounded-lg border border-border/70 bg-surface-2/40 p-1 shadow-elev-1 sm:flex"
        data-testid="admin-stats-loading"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-6 w-[3.75rem] rounded-md" />
        ))}
      </div>
    );
  }

  if (!stats) return null;

  const cells: StatDef[] = [
    { label: "项目", value: stats.project_count, Icon: FolderKanban },
    { label: "一级团队", value: stats.primary_team_count, Icon: Building2 },
    { label: "二级团队", value: stats.secondary_team_count, Icon: Network },
    { label: "用户", value: stats.user_count, Icon: Users },
    { label: "模型", value: stats.model_count, Icon: Boxes },
  ];

  return (
    <div className="hidden items-stretch divide-x divide-border/70 rounded-lg border border-border/70 bg-surface-2/40 shadow-elev-1 backdrop-blur-sm sm:flex">
      {cells.map((c) => (
        <StatCell key={c.label} {...c} />
      ))}
    </div>
  );
}
