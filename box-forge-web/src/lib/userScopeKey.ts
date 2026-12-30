/** 按用户范围缓存时认的三段身份（字段都可能缺：未登录、旧的本地登录态）。 */
export type UserScope = { id?: string | null; role?: string | null; secondary_team_id?: string | null };

/** 「用户 id / 角色 / 二级团队」三段：按用户范围缓存的查询键（换团队 / 角色后不串）共用。 */
export function userScopeKey(user: UserScope | null | undefined) {
  return [user?.id ?? "anonymous", user?.role ?? "anonymous", user?.secondary_team_id ?? "no-team"] as const;
}
