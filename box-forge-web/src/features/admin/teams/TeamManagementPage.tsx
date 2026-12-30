import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../../../lib/api";
import { UserMinus } from "lucide-react";
import { Alert, Button, ConfirmDialog, Skeleton } from "../../../shared/components/forge";
import { useAuthStore } from "../../auth/store";
import { BulkAddMembersDialog } from "./components/BulkAddMembersDialog";
import { CreatePrimaryTeamDialog } from "./components/CreatePrimaryTeamDialog";
import { CreateSecondaryTeamDialog } from "./components/CreateSecondaryTeamDialog";
import { DeleteTeamConfirmDialog } from "./components/DeleteTeamConfirmDialog";
import { PrimaryTeamCards } from "./components/PrimaryTeamCards";
import { RenameTeamDialog } from "./components/RenameTeamDialog";
import { FeatureAccessPanel } from "../feature-access/FeatureAccessPanel";
import { SecondaryTeamRail, type SecondarySelection } from "./components/SecondaryTeamRail";
import { SelectedTeamPanelHeader } from "./components/SelectedTeamPanelHeader";
import { TeamMemberTable } from "./components/TeamMemberTable";
import { resolveDefaultPrimaryId } from "./selection";
import type { PrimaryTeamNode, TeamMember } from "./types";
import {
  useBulkAddMembers,
  useCreatePrimary,
  useCreateSecondary,
  useDeletePrimary,
  useDeleteSecondary,
  useRemoveMember,
  useRenamePrimary,
  useRenameSecondary,
  useTeamsQuery,
} from "./useTeams";

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) return error.message;
  return fallback;
}

/** 一级团队下全部成员（铺平各二级）。 */
function allMembersOf(primary: PrimaryTeamNode): TeamMember[] {
  return primary.secondary_teams.flatMap((s) => s.members);
}

export function TeamManagementPage() {
  const managedPrimaryTeamId = useAuthStore((s) => s.user?.managed_primary_team_id ?? null);
  const { data: tree, isLoading } = useTeamsQuery();

  const primaryTeams = useMemo(() => tree?.primary_teams ?? [], [tree]);

  const [selectedPrimaryId, setSelectedPrimaryId] = useState<string | null>(null);
  const [selectedSecondaryId, setSelectedSecondaryId] = useState<SecondarySelection>("all");

  // 树到达后把选中态对齐到默认一级（team_admin→managed / system_admin→first）；
  // 若当前选中的一级已不在树里（删除后）也重置。二级回 "all"。
  useEffect(() => {
    if (primaryTeams.length === 0) {
      setSelectedPrimaryId(null);
      return;
    }
    setSelectedPrimaryId((prev) => {
      if (prev && primaryTeams.some((t) => t.id === prev)) return prev;
      return resolveDefaultPrimaryId(primaryTeams, managedPrimaryTeamId);
    });
  }, [primaryTeams, managedPrimaryTeamId]);

  const selectedPrimary = primaryTeams.find((t) => t.id === selectedPrimaryId) ?? null;

  // 选中的一级变了 → 二级回 "all"；选中的二级若已不在该一级里也回 "all"。
  useEffect(() => {
    setSelectedSecondaryId((prev) => {
      if (prev === "all") return prev;
      if (selectedPrimary?.secondary_teams.some((s) => s.id === prev)) return prev;
      return "all";
    });
  }, [selectedPrimary]);

  // ─── dialog 开关 + 反馈态 ─────────────────────────────────────
  const [createPrimaryOpen, setCreatePrimaryOpen] = useState(false);
  const [createSecondaryOpen, setCreateSecondaryOpen] = useState(false);
  const [bulkAddOpen, setBulkAddOpen] = useState(false);
  const [renamePrimaryOpen, setRenamePrimaryOpen] = useState(false);
  const [deletePrimaryOpen, setDeletePrimaryOpen] = useState(false);
  const [renameSecondaryTarget, setRenameSecondaryTarget] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [deleteSecondaryTarget, setDeleteSecondaryTarget] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [removeMemberTarget, setRemoveMemberTarget] = useState<{ id: string; name: string } | null>(
    null,
  );

  const [createPrimaryError, setCreatePrimaryError] = useState<string>();
  const [createSecondaryError, setCreateSecondaryError] = useState<string>();
  const [renamePrimaryError, setRenamePrimaryError] = useState<string>();
  const [deletePrimaryError, setDeletePrimaryError] = useState<string>();
  const [renameSecondaryError, setRenameSecondaryError] = useState<string>();
  const [deleteSecondaryError, setDeleteSecondaryError] = useState<string>();
  const [removeMemberError, setRemoveMemberError] = useState<string>();
  const [bulkAddError, setBulkAddError] = useState<string>();
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const noticeOk = (text: string) => setNotice({ kind: "success", text });

  // ─── mutation ────────────────────────────────────────────────
  const createPrimary = useCreatePrimary({
    onSuccess: () => {
      setCreatePrimaryOpen(false);
      noticeOk("一级团队已创建。");
    },
    onError: (e) => setCreatePrimaryError(errorText(e, "创建失败，请稍后再试。")),
  });
  const createSecondary = useCreateSecondary({
    onSuccess: () => {
      setCreateSecondaryOpen(false);
      noticeOk("二级团队已创建。");
    },
    onError: (e) => setCreateSecondaryError(errorText(e, "创建失败，请稍后再试。")),
  });
  const renamePrimary = useRenamePrimary({
    onSuccess: () => {
      setRenamePrimaryOpen(false);
      noticeOk("一级团队已重命名。");
    },
    onError: (e) => setRenamePrimaryError(errorText(e, "保存失败，请稍后再试。")),
  });
  const deletePrimary = useDeletePrimary({
    onSuccess: () => {
      setDeletePrimaryOpen(false);
      noticeOk("一级团队已删除。");
    },
    onError: (e) => setDeletePrimaryError(errorText(e, "删除失败，请稍后再试。")),
  });
  const renameSecondary = useRenameSecondary({
    onSuccess: () => {
      setRenameSecondaryTarget(null);
      noticeOk("二级团队已重命名。");
    },
    onError: (e) => setRenameSecondaryError(errorText(e, "保存失败，请稍后再试。")),
  });
  const deleteSecondary = useDeleteSecondary({
    onSuccess: () => {
      setDeleteSecondaryTarget(null);
      noticeOk("二级团队已删除。");
    },
    onError: (e) => setDeleteSecondaryError(errorText(e, "删除失败，请稍后再试。")),
  });
  const bulkAdd = useBulkAddMembers({
    onSuccess: (result) => {
      setBulkAddOpen(false);
      const added = result.assigned.length;
      const skipped = result.skipped.length;
      noticeOk(
        skipped > 0
          ? `已添加 ${added} 人（${skipped} 人已有团队，已跳过）。`
          : `已添加 ${added} 人。`,
      );
    },
    onError: (e) => setBulkAddError(errorText(e, "添加失败，请稍后再试。")),
  });
  const removeMember = useRemoveMember({
    onSuccess: () => {
      setRemoveMemberTarget(null);
      noticeOk("成员已移出团队。");
    },
    onError: (e) => setRemoveMemberError(errorText(e, "移出失败，请稍后再试。")),
  });

  // ─── 派生：当前范围成员 + 二级名映射 ─────────────────────────
  const secondaryNameById = useMemo(() => {
    const map: Record<string, string> = {};
    selectedPrimary?.secondary_teams.forEach((s) => {
      map[s.id] = s.name;
    });
    return map;
  }, [selectedPrimary]);

  const visibleMembers = useMemo<TeamMember[]>(() => {
    if (!selectedPrimary) return [];
    if (selectedSecondaryId === "all") return allMembersOf(selectedPrimary);
    const sec = selectedPrimary.secondary_teams.find((s) => s.id === selectedSecondaryId);
    return sec?.members ?? [];
  }, [selectedPrimary, selectedSecondaryId]);

  const bulkAddDefaultSecondary =
    selectedSecondaryId !== "all"
      ? selectedSecondaryId
      : (selectedPrimary?.secondary_teams[0]?.id ?? null);
  const selectedSecondary =
    selectedSecondaryId === "all"
      ? null
      : (selectedPrimary?.secondary_teams.find((s) => s.id === selectedSecondaryId) ?? null);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex gap-2.5">
          <Skeleton className="h-[70px] w-[148px]" />
          <Skeleton className="h-[70px] w-[148px]" />
          <Skeleton className="h-[70px] w-[148px]" />
        </div>
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!tree || primaryTeams.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
        <div>
          <h2 className="font-display text-xl font-semibold text-fg">还没有任何团队</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-fg-muted">
            {tree?.can_create_primary
              ? "先创建一座一级团队工坊，再在它下面分二级团队、编入成员。"
              : "你管辖的一级团队尚未建立，请联系系统管理员。"}
          </p>
        </div>
        {tree?.can_create_primary && (
          <Button
            type="button"
            onClick={() => {
              setCreatePrimaryError(undefined);
              setCreatePrimaryOpen(true);
            }}
            variant="forge"
            size="sm"
            className="rounded-[10px]"
          >
            创建一级团队
          </Button>
        )}
        <CreatePrimaryTeamDialog
          open={createPrimaryOpen}
          onOpenChange={(o) => {
            setCreatePrimaryOpen(o);
            if (!o) setCreatePrimaryError(undefined);
          }}
          onSubmit={(name) => {
            setCreatePrimaryError(undefined);
            createPrimary.mutate(name);
          }}
          isPending={createPrimary.isPending}
          errorMessage={createPrimaryError}
        />
      </div>
    );
  }

  const canManageSelected = selectedPrimary?.can_manage ?? false;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-xl font-bold tracking-tight text-fg">团队管理</h2>
        <p className="mt-1 text-sm text-fg-muted">维护一级 / 二级团队的层级结构与成员归属。</p>
      </div>

      {notice && (
        <Alert
          role={notice.kind === "error" ? "alert" : "status"}
          variant={notice.kind === "error" ? "error" : "forge"}
        >
          {notice.text}
        </Alert>
      )}

      <PrimaryTeamCards
        teams={primaryTeams}
        selectedId={selectedPrimaryId}
        canCreatePrimary={tree.can_create_primary}
        onSelect={setSelectedPrimaryId}
        onCreate={() => {
          setCreatePrimaryError(undefined);
          setCreatePrimaryOpen(true);
        }}
      />

      {selectedPrimary && (
        <section className="overflow-hidden rounded-xl border border-border dark:bg-surface dark:shadow-elev-1">
          <SelectedTeamPanelHeader
            team={selectedPrimary}
            canManage={canManageSelected}
            canCreatePrimary={tree.can_create_primary}
            onBulkAdd={() => {
              setBulkAddError(undefined);
              setBulkAddOpen(true);
            }}
            onRenamePrimary={() => {
              setRenamePrimaryError(undefined);
              setRenamePrimaryOpen(true);
            }}
            onDeletePrimary={() => {
              setDeletePrimaryError(undefined);
              setDeletePrimaryOpen(true);
            }}
          />

          <div className="flex flex-col md:flex-row md:items-stretch">
            <div className="border-b border-border md:border-b-0 md:border-r">
              <SecondaryTeamRail
                primaryMemberCount={selectedPrimary.member_count}
                secondaryTeams={selectedPrimary.secondary_teams}
                selectedSecondaryId={selectedSecondaryId}
                canManage={canManageSelected}
                onSelectSecondary={setSelectedSecondaryId}
                onCreateSecondary={() => {
                  setCreateSecondaryError(undefined);
                  setCreateSecondaryOpen(true);
                }}
                onRenameSecondary={(id) => {
                  const sec = selectedPrimary.secondary_teams.find((s) => s.id === id);
                  if (!sec) return;
                  setRenameSecondaryError(undefined);
                  setRenameSecondaryTarget({ id: sec.id, name: sec.name });
                }}
                onDeleteSecondary={(id) => {
                  const sec = selectedPrimary.secondary_teams.find((s) => s.id === id);
                  if (!sec) return;
                  setDeleteSecondaryError(undefined);
                  setDeleteSecondaryTarget({ id: sec.id, name: sec.name });
                }}
              />
            </div>

            <div className="min-w-0 flex-1">
              {selectedSecondary ? (
                <div className="border-b border-border p-4">
                  <h3 className="mb-3 text-sm font-medium text-fg">功能权限</h3>
                  <FeatureAccessPanel key={selectedSecondary.id} subjectType="secondary_team" subjectId={selectedSecondary.id} />
                </div>
              ) : (
                <p className="border-b border-border p-4 text-sm text-fg-muted">选择二级团队查看功能权限</p>
              )}
              <TeamMemberTable
                members={visibleMembers}
                secondaryNameById={secondaryNameById}
                showSecondary={selectedSecondaryId === "all"}
                canManage={canManageSelected}
                onRemove={(userId) => {
                  const member = visibleMembers.find((m) => m.id === userId);
                  if (!member) return;
                  setRemoveMemberError(undefined);
                  setRemoveMemberTarget({ id: member.id, name: member.name });
                }}
              />
            </div>
          </div>
        </section>
      )}

      <CreatePrimaryTeamDialog
        open={createPrimaryOpen}
        onOpenChange={(o) => {
          setCreatePrimaryOpen(o);
          if (!o) setCreatePrimaryError(undefined);
        }}
        onSubmit={(name) => {
          setCreatePrimaryError(undefined);
          createPrimary.mutate(name);
        }}
        isPending={createPrimary.isPending}
        errorMessage={createPrimaryError}
      />

      {selectedPrimary && (
        <>
          <CreateSecondaryTeamDialog
            open={createSecondaryOpen}
            onOpenChange={(o) => {
              setCreateSecondaryOpen(o);
              if (!o) setCreateSecondaryError(undefined);
            }}
            primaryTeamName={selectedPrimary.name}
            onSubmit={(name) => {
              setCreateSecondaryError(undefined);
              createSecondary.mutate({ primaryId: selectedPrimary.id, name });
            }}
            isPending={createSecondary.isPending}
            errorMessage={createSecondaryError}
          />

          <BulkAddMembersDialog
            open={bulkAddOpen}
            onOpenChange={(o) => {
              setBulkAddOpen(o);
              if (!o) setBulkAddError(undefined);
            }}
            secondaryTeams={selectedPrimary.secondary_teams}
            defaultSecondaryId={bulkAddDefaultSecondary}
            onSubmit={(secondaryId, userIds) => {
              setBulkAddError(undefined);
              bulkAdd.mutate({ secondaryId, userIds });
            }}
            isPending={bulkAdd.isPending}
            errorMessage={bulkAddError}
          />

          <RenameTeamDialog
            open={renamePrimaryOpen}
            onOpenChange={(o) => {
              setRenamePrimaryOpen(o);
              if (!o) setRenamePrimaryError(undefined);
            }}
            tier="primary"
            currentName={selectedPrimary.name}
            onSubmit={(name) => {
              setRenamePrimaryError(undefined);
              renamePrimary.mutate({ id: selectedPrimary.id, name });
            }}
            isPending={renamePrimary.isPending}
            errorMessage={renamePrimaryError}
          />

          <DeleteTeamConfirmDialog
            open={deletePrimaryOpen}
            onOpenChange={(o) => {
              setDeletePrimaryOpen(o);
              if (!o) setDeletePrimaryError(undefined);
            }}
            tier="primary"
            teamName={selectedPrimary.name}
            onConfirm={() => {
              setDeletePrimaryError(undefined);
              deletePrimary.mutate(selectedPrimary.id);
            }}
            isPending={deletePrimary.isPending}
            errorMessage={deletePrimaryError}
          />
        </>
      )}

      <RenameTeamDialog
        open={renameSecondaryTarget !== null}
        onOpenChange={(o) => {
          if (!o) {
            setRenameSecondaryTarget(null);
            setRenameSecondaryError(undefined);
          }
        }}
        tier="secondary"
        currentName={renameSecondaryTarget?.name ?? ""}
        primaryTeamName={selectedPrimary?.name}
        onSubmit={(name) => {
          if (!renameSecondaryTarget) return;
          setRenameSecondaryError(undefined);
          renameSecondary.mutate({ id: renameSecondaryTarget.id, name });
        }}
        isPending={renameSecondary.isPending}
        errorMessage={renameSecondaryError}
      />

      <DeleteTeamConfirmDialog
        open={deleteSecondaryTarget !== null}
        onOpenChange={(o) => {
          if (!o) {
            setDeleteSecondaryTarget(null);
            setDeleteSecondaryError(undefined);
          }
        }}
        tier="secondary"
        teamName={deleteSecondaryTarget?.name ?? ""}
        onConfirm={() => {
          if (!deleteSecondaryTarget) return;
          setDeleteSecondaryError(undefined);
          deleteSecondary.mutate(deleteSecondaryTarget.id);
        }}
        isPending={deleteSecondary.isPending}
        errorMessage={deleteSecondaryError}
      />

      <ConfirmDialog
        open={removeMemberTarget !== null}
        onOpenChange={(o) => {
          if (!o) {
            setRemoveMemberTarget(null);
            setRemoveMemberError(undefined);
          }
        }}
        icon={<UserMinus size={20} strokeWidth={1.7} />}
        title={`移出「${removeMemberTarget?.name ?? ""}」？`}
        description="移出后该成员回到未分配团队池，可在用户管理或批量添加里重新编入。"
        confirmLabel="确认移出"
        pendingLabel="移出中…"
        onConfirm={() => {
          if (!removeMemberTarget) return;
          setRemoveMemberError(undefined);
          removeMember.mutate(removeMemberTarget.id);
        }}
        isPending={removeMember.isPending}
        errorMessage={removeMemberError}
      />
    </div>
  );
}
