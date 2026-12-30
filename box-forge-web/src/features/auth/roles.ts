export type Role = "system_admin" | "team_admin" | "member";

export const ROLE_RANK: Record<Role, number> = {
  member: 0,
  team_admin: 1,
  system_admin: 2,
};

/** role 是否达到 min 门槛。undefined / 未知字符串（陈旧 localStorage）一律 false。 */
export function hasMinRole(role: Role | undefined, min: Role): boolean {
  if (role === undefined || !(role in ROLE_RANK)) return false;
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

/** 头像菜单徽章文案；member / undefined 无徽章。 */
export function roleLabel(role: Role | undefined): string | null {
  if (role === "system_admin") return "系统管理员";
  if (role === "team_admin") return "团队管理员";
  return null;
}
