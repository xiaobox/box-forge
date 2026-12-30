import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../../../lib/api";
import { Alert, Skeleton } from "../../../shared/components/forge";
import { useAuthStore } from "../../auth/store";
import { useTeamsQuery } from "../teams/useTeams";
import { ChangeRoleDialog } from "./components/ChangeRoleDialog";
import { ChangeTeamDialog } from "./components/ChangeTeamDialog";
import { DisableUserDialog } from "./components/DisableUserDialog";
import { UsersTable } from "./components/UsersTable";
import {
  UsersToolbar,
  type RoleFilter,
  type TeamFilter,
} from "./components/UsersToolbar";
import {
  useChangeTeam,
  useUpdateRole,
  useUpdateUserStatus,
  useUsersQuery,
} from "./useUsers";
import type { UserAdminItem } from "../../../lib/types";

import { AdminPagination } from "../shared/AdminPagination";

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 250;
const NOTICE_DISMISS_MS = 5000;

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) return error.message;
  return fallback;
}

export function UserManagementPage() {
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);

  const [rawSearch, setRawSearch] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<RoleFilter>("all");
  const [team, setTeam] = useState<TeamFilter>("all");
  const [offset, setOffset] = useState(0);

  // 搜索防抖（与 BulkAddMembersDialog 同范式）。任一筛选变更回到第一页。
  useEffect(() => {
    const t = setTimeout(() => setSearch(rawSearch.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [rawSearch]);
  useEffect(() => {
    setOffset(0);
  }, [search, role, team]);

  const { data: tree } = useTeamsQuery();
  const primaryTeams = useMemo(() => tree?.primary_teams ?? [], [tree]);

  const { data, isLoading, isPlaceholderData } = useUsersQuery({
    q: search,
    role,
    team_id: team,
    limit: PAGE_SIZE,
    offset,
  });

  const users = data?.items ?? [];
  const total = data?.total ?? 0;

  const [roleTarget, setRoleTarget] = useState<UserAdminItem | null>(null);
  const [teamTarget, setTeamTarget] = useState<UserAdminItem | null>(null);
  const [roleError, setRoleError] = useState<string>();
  const [teamError, setTeamError] = useState<string>();
  const [disableTarget, setDisableTarget] = useState<UserAdminItem | null>(null);
  const [disableError, setDisableError] = useState<string>();
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // 操作结果提示自动消失：常驻会被误读成页面级状态警告（尤其「已停用」类文案）。
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), NOTICE_DISMISS_MS);
    return () => clearTimeout(t);
  }, [notice]);

  const updateRole = useUpdateRole({
    onSuccess: () => {
      setRoleTarget(null);
      setNotice({ kind: "success", text: "角色已更新。" });
    },
    onError: (e) => setRoleError(errorText(e, "更新失败，请稍后再试。")),
  });
  const changeTeam = useChangeTeam({
    onSuccess: () => {
      setTeamTarget(null);
      setNotice({ kind: "success", text: "团队归属已更新。" });
    },
    onError: (e) => setTeamError(errorText(e, "更新失败，请稍后再试。")),
  });
  const updateStatus = useUpdateUserStatus({
    onSuccess: (data) => {
      setDisableTarget(null);
      setNotice({
        kind: "success",
        text:
          data.status === "disabled"
            ? `已停用 ${data.display_name} 的账号。`
            : `已重新启用 ${data.display_name} 的账号。`,
      });
    },
    onError: (e, vars) => {
      if (vars.payload.status === "disabled") {
        setDisableError(errorText(e, "停用失败，请稍后再试。"));
      } else {
        setNotice({ kind: "error", text: errorText(e, "启用失败，请稍后再试。") });
      }
    },
  });
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + PAGE_SIZE, total);
  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  return (
    <section>
      <div className="mb-6">
        <h2 className="font-display text-xl font-bold tracking-tight text-fg">用户管理</h2>
        <p className="mt-1 text-sm text-fg-muted">维护成员的平台角色与团队归属。</p>
      </div>

      {notice && (
        <Alert
          role={notice.kind === "error" ? "alert" : "status"}
          variant={notice.kind === "error" ? "error" : "forge"}
          className="mb-5"
        >
          {notice.text}
        </Alert>
      )}

      <UsersToolbar
        search={rawSearch}
        onSearchChange={setRawSearch}
        role={role}
        onRoleChange={setRole}
        team={team}
        onTeamChange={setTeam}
        primaryTeams={primaryTeams}
      />

      {isPlaceholderData && (
        <p role="status" className="mt-3 text-sm text-fg-muted">
          正在更新筛选结果，暂时显示上一次结果。
        </p>
      )}

      <div className="mt-6">
        {isLoading ? (
          <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-border">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[68px] w-full rounded-none" />
            ))}
          </div>
        ) : (
          <UsersTable
            users={users}
            currentUserId={currentUserId}
            onChangeRole={(u) => {
              setRoleError(undefined);
              setRoleTarget(u);
            }}
            onChangeTeam={(u) => {
              setTeamError(undefined);
              setTeamTarget(u);
            }}
            onDisable={(u) => {
              setDisableError(undefined);
              setDisableTarget(u);
            }}
            onEnable={(u) => updateStatus.mutate({ id: u.id, payload: { status: "active" } })}
          />
        )}
      </div>

      {total > 0 && <AdminPagination
        range={<>共 {total} 人 · 第 {start}–{end} 位</>}
        canPrev={canPrev} canNext={canNext}
        onPrev={() => setOffset(o => Math.max(0, o - PAGE_SIZE))}
        onNext={() => setOffset(o => o + PAGE_SIZE)} />}


      {roleTarget && (
        <ChangeRoleDialog
          open
          user={roleTarget}
          isSelf={roleTarget.id === currentUserId}
          isPending={updateRole.isPending}
          errorMessage={roleError}
          onOpenChange={(o) => {
            if (!o) {
              setRoleTarget(null);
              setRoleError(undefined);
            }
          }}
          onSubmit={(payload) => {
            setRoleError(undefined);
            updateRole.mutate({ id: roleTarget.id, payload });
          }}
        />
      )}

      {teamTarget && (
        <ChangeTeamDialog
          open
          user={teamTarget}
          primaryTeams={primaryTeams}
          isPending={changeTeam.isPending}
          errorMessage={teamError}
          onOpenChange={(o) => {
            if (!o) {
              setTeamTarget(null);
              setTeamError(undefined);
            }
          }}
          onSubmit={(payload) => {
            setTeamError(undefined);
            changeTeam.mutate({ id: teamTarget.id, payload });
          }}
        />
      )}

      {disableTarget && (
        <DisableUserDialog
          open
          user={disableTarget}
          isPending={updateStatus.isPending}
          errorMessage={disableError}
          onOpenChange={(o) => {
            if (!o) {
              setDisableTarget(null);
              setDisableError(undefined);
            }
          }}
          onConfirm={() =>
            updateStatus.mutate({ id: disableTarget.id, payload: { status: "disabled" } })
          }
        />
      )}
    </section>
  );
}
