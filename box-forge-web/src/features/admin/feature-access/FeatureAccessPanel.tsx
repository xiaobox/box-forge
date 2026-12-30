import { Alert, Button } from "../../../shared/components/forge";
import { ForgeShimmer } from "../../../shared/loading/ForgeShimmer";
import { userMessage } from "../../../lib/userMessage";
import { FeatureAccessRow } from "./FeatureAccessRow";
import { useFeatures, useTeamFeatureAccess, useUserFeatureAccess } from "./useFeatureAccess";
import type { FeatureAccessRow as AccessRow } from "./types";

export interface FeatureAccessPanelProps { subjectType: "user" | "secondary_team"; subjectId: string }
export function FeatureAccessPanel({ subjectType, subjectId }: FeatureAccessPanelProps) {
  const features = useFeatures();
  const user = useUserFeatureAccess(subjectType === "user" ? subjectId : null);
  const team = useTeamFeatureAccess(subjectType === "secondary_team" ? subjectId : null);
  const target = subjectType === "user" ? user : team;
  const loading = (!features.data && features.isPending) || (!target.data && target.isPending);
  const error = features.error ?? target.error;
  const rows: AccessRow[] = subjectType === "user" ? user.data?.items.map(access => ({ subject_type: "user", subject: user.data!.subject, access })) ?? [] :
    team.data?.items.map(access => ({ subject_type: "secondary_team", subject: team.data!.subject, access })) ?? [];
  const retry = () => { void features.refetch(); void target.refetch(); };
  return <section className="min-w-0" aria-label="功能权限">
    {subjectType === "user" && user.data && <div className="mb-4 min-w-0 rounded-lg bg-surface-2 px-4 py-3 text-xs text-fg-muted">
      <p className="break-words font-medium text-fg">{user.data.subject.display_name}</p>
      <p className="mt-1 break-words">{[user.data.subject.primary_team_name, user.data.subject.secondary_team_name].filter(Boolean).join(" / ") || "未分配团队"}</p>
      {user.data.subject.email && <p className="mt-1 break-all">{user.data.subject.email}</p>}
    </div>}
    {error && <Alert role="alert" variant="error" className="mb-3">{userMessage(error, "功能权限读取失败")}
      <Button variant="ghost" size="sm" onClick={retry}>重新读取</Button></Alert>}
    {loading && !error && <div role="status" className="space-y-3 p-4"><span className="sr-only">正在读取功能权限</span><ForgeShimmer className="h-5 w-28" /><ForgeShimmer className="h-12 w-full" /></div>}
    {!loading && features.data && target.data && <div className="overflow-hidden rounded-lg border border-border bg-surface">
      {rows.length === 0 ? <p className="p-6 text-center text-sm text-fg-muted">暂无可管理的功能</p> : rows.map(row => {
        const feature = features.data.items.find(item => item.key === row.access.feature_key);
        return feature ? <FeatureAccessRow key={`${subjectType}-${subjectId}-${feature.key}`} feature={feature} row={row} mode={subjectType === "secondary_team" ? "manage" : "status"} /> : null;
      })}
    </div>}
  </section>;
}
