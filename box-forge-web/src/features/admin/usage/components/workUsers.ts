import type { UsageMember, UserWorksUser } from "../types";
import type { WorkUser } from "./UserWorkSwitcher";

function teamLabel(primary: string | null, secondary: string | null): string | null {
  return primary && secondary ? `${primary} · ${secondary}` : (primary ?? secondary);
}

/**
 * 切换器清单（计划 D47，推翻 F8 ADR-7）：统计里有产能的成员在前（带作品数），范围内成员里其余的跟在后面（作品数 0；团队管理员只有在职，系统管理员含已停用），
 * 按 id 去重；正在看的成员两份清单里都没有时补上（从作品详情直达一个零产出成员，切换器也能显示名字）。
 */
export function mergeWorkUsers(
  stats: WorkUser[],
  members: UsageMember[],
  current: UserWorksUser | undefined,
): WorkUser[] {
  const seen = new Set(stats.map((u) => u.userId));
  const merged = [...stats];
  for (const m of members) {
    if (seen.has(m.user_id)) continue;
    seen.add(m.user_id);
    merged.push({
      userId: m.user_id,
      name: m.name,
      initials: m.initials,
      sublabel: teamLabel(m.primary_team_label, m.secondary_team_label),
      total: 0,
      search: m.search,
      disabled: m.disabled === true,
    });
  }
  if (current && !seen.has(current.id)) {
    merged.push({
      userId: current.id,
      name: current.name,
      initials: current.initials,
      sublabel: teamLabel(current.primary_team_label, current.secondary_team_label),
      total: 0,
      search: current.name,
    });
  }
  return merged;
}
