import type { PrimaryTeamNode } from "./types";

/**
 * 默认选中的一级团队：team_admin 优先落到其 managed_primary_team_id（须在可见树内），
 * 否则（system_admin / managed 不在树内）落第一项。空树返 null。
 * 范围真源在后端——这里只挑「默认聚焦哪棵树」，team_admin 拉到的树本就只含其管辖一级。
 */
export function resolveDefaultPrimaryId(
  teams: PrimaryTeamNode[],
  managedPrimaryTeamId: string | null,
): string | null {
  if (teams.length === 0) return null;
  if (managedPrimaryTeamId && teams.some((t) => t.id === managedPrimaryTeamId)) {
    return managedPrimaryTeamId;
  }
  return teams[0].id;
}
