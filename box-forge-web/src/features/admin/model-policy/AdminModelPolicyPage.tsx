import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { BoxMascot } from "../../../shared/loading";
import { Alert, EmptyState, Skeleton } from "../../../shared/components/forge";
import { SectionLabel } from "../../../shared/components/forge/SectionLabel";
import { useAuthStore } from "../../auth/store";
import { hasMinRole } from "../../auth/roles";
import { useTeamsQuery } from "../teams/useTeams";
import { PolicyTree } from "./PolicyTree";
import { TeamScopePicker } from "./TeamScopePicker";
import { useModelPolicyTree } from "./useModelPolicy";

/**
 * 模型权限配置页（F7）：按二级团队配置可用生成模型。
 * 三级联动树（能力类型整类开关 → 厂商 → 单模型）点即生效（ADR-7）。
 * system_admin + team_admin 可达（ADR-9 修订，对齐 PRD MOD-01）；team_admin 的作用域
 * 限制由后端 require_manage_secondary_team + team 选择器只列其管辖范围共同保证。
 */
export function AdminModelPolicyPage() {
  const role = useAuthStore((s) => s.user?.role);
  if (!hasMinRole(role, "team_admin")) {
    return <Navigate to="/admin/teams" replace />;
  }
  return <AdminModelPolicyWorkspace />;
}

function AdminModelPolicyWorkspace() {
  const { data: teamTree, isLoading: teamsLoading } = useTeamsQuery();
  const primaryTeams = useMemo(() => teamTree?.primary_teams ?? [], [teamTree]);

  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [secondaryId, setSecondaryId] = useState<string | null>(null);

  // 团队树到达后对齐默认作用域：首个一级 → 其首个二级。
  useEffect(() => {
    if (primaryTeams.length === 0) {
      setPrimaryId(null);
      return;
    }
    setPrimaryId((prev) => (prev && primaryTeams.some((t) => t.id === prev) ? prev : primaryTeams[0].id));
  }, [primaryTeams]);

  const selectedPrimary = primaryTeams.find((t) => t.id === primaryId) ?? null;
  useEffect(() => {
    const secs = selectedPrimary?.secondary_teams ?? [];
    setSecondaryId((prev) => (prev && secs.some((s) => s.id === prev) ? prev : (secs[0]?.id ?? null)));
  }, [selectedPrimary]);

  const { data: policyTree, isLoading: policyLoading } = useModelPolicyTree(secondaryId);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-fg">模型权限</h2>
        <p className="mt-1 text-sm text-fg-muted">
          为每个二级团队的普通成员挑选可用的生成模型。改动即时生效，团队成员下次进入时同步。
        </p>
      </div>

      <Alert
        variant="info"
        icon={<ShieldCheck size={16} strokeWidth={1.75} />}
        heading="这不是管理员自己的模型开关"
      >
        这里配置的是普通成员在生成页可见和可提交的模型范围。系统管理员与团队管理员始终保留全部生成模型权限，用于排障、验收和兜底。
      </Alert>

      {teamsLoading ? (
        <Skeleton className="h-32 w-full rounded-2xl" />
      ) : primaryTeams.length === 0 ? (
        <EmptyState
          icon={<BoxMascot size={56} />}
          title="还没有可配置的团队"
          description="先到「团队」里建好一级团队与二级团队，再回来为它们分配模型。"
          className="border-0 bg-transparent py-20"
        />
      ) : (
        <>
          <TeamScopePicker
            primaryTeams={primaryTeams}
            selectedPrimaryId={primaryId}
            selectedSecondaryId={secondaryId}
            onSelectPrimary={setPrimaryId}
            onSelectSecondary={setSecondaryId}
          />

          <div className="flex flex-col gap-3">
            <SectionLabel label="普通成员可用模型" />
            {!secondaryId ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-fg-muted">
                先在上方选一个二级团队，再为它配置模型权限。
              </div>
            ) : policyLoading || !policyTree ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : (
              <PolicyTree
                key={secondaryId}
                secondaryTeamId={secondaryId}
                tree={policyTree}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
