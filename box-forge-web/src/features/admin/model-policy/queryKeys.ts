/** 该二级团队的模型权限策略树缓存键。PUT 后 invalidate 它 + ["models"]（成员列表）。 */
export function modelPolicyQueryKey(secondaryTeamId: string) {
  return ["admin", "model-policy", secondaryTeamId] as const;
}
