import { Pencil, Trash2, UserPlus } from "lucide-react";
import { Button } from "../../../../shared/components/forge";
import type { PrimaryTeamNode } from "../types";

interface Props {
  team: PrimaryTeamNode;
  canManage: boolean;
  /** = system_admin。删一级团队入口仅对 system_admin 且可管理的团队露出。 */
  canCreatePrimary: boolean;
  onBulkAdd: () => void;
  onRenamePrimary: () => void;
  onDeletePrimary: () => void;
}

/** 一级团队空 = 无二级团队且无成员，方可删除（后端 ADR-5 前置，前端先 disabled 提示）。 */
function isEmpty(team: PrimaryTeamNode): boolean {
  return team.secondary_teams.length === 0 && team.member_count === 0;
}

/**
 * 选中团队面板的头部：左侧身份（色点 + 名 + 「N 名成员 · M 个二级团队」摘要），
 * 右侧团队级操作。批量添加成员仅 can_manage 露出（无二级团队时 disabled）；
 * 删除一级仅 system_admin 可管理时露出，非空 disabled + tooltip。
 * 创建二级团队属层级新增，下放到二级 rail 底部（SecondaryTeamRail）。
 */
export function SelectedTeamPanelHeader({
  team,
  canManage,
  canCreatePrimary,
  onBulkAdd,
  onRenamePrimary,
  onDeletePrimary,
}: Props) {
  const secondaryCount = team.secondary_teams.length;
  const canBulkAdd = secondaryCount > 0;
  const canShowPrimaryWrite = canCreatePrimary && team.can_manage;
  const deletable = isEmpty(team);

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden
          className="h-2.5 w-2.5 shrink-0 rounded-full bg-fg-subtle ring-2 ring-bg/40"
          style={{ backgroundColor: team.color ?? undefined }}
        />
        <h3 className="truncate text-base font-semibold text-fg">{team.name}</h3>
      </div>

      {canManage && (
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            disabled={!canBulkAdd}
            onClick={onBulkAdd}
            title={canBulkAdd ? undefined : "请先创建二级团队，再批量添加成员"}
            variant="ghost"
            size="sm"
            iconLeft={<UserPlus size={14} strokeWidth={1.85} />}
            className="h-8 px-2.5 text-xs text-ember-text hover:bg-ember-500/10 disabled:text-fg-subtle disabled:hover:bg-transparent"
          >
            批量添加成员
          </Button>
          {canShowPrimaryWrite && (
            <>
              <Button
                type="button"
                onClick={onRenamePrimary}
                variant="ghost"
                size="sm"
                iconLeft={<Pencil size={13} strokeWidth={1.85} />}
                className="h-8 px-2.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                重命名
              </Button>
              <Button
                type="button"
                disabled={!deletable}
                onClick={onDeletePrimary}
                title={deletable ? undefined : "请先清空该一级团队下的二级团队和成员"}
                variant="ghost"
                size="sm"
                iconLeft={<Trash2 size={13} strokeWidth={1.85} />}
                className="h-8 px-2.5 text-xs text-error hover:bg-error/10 disabled:text-fg-subtle disabled:hover:bg-transparent focus-visible:ring-error/40"
              >
                删除一级团队
              </Button>
            </>
          )}
        </div>
      )}
    </header>
  );
}
