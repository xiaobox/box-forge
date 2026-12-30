import { Layers, Pencil, Plus, Trash2 } from "lucide-react";
import { cx } from "../../../../shared/components/forge/utils";
import type { SecondaryTeamNode } from "../types";
import { TeamLabel } from "./TeamLabel";

/** "all" 表示「全部」聚合视图（成员区显示该一级全员）。 */
export type SecondarySelection = string | "all";

interface Props {
  primaryMemberCount: number;
  secondaryTeams: SecondaryTeamNode[];
  selectedSecondaryId: SecondarySelection;
  canManage: boolean;
  onSelectSecondary: (id: SecondarySelection) => void;
  onCreateSecondary: () => void;
  onRenameSecondary: (id: string) => void;
  onDeleteSecondary: (id: string) => void;
}

interface RailItemProps {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
  editable?: { onRename: () => void };
  /** 仅二级团队行可删（聚合「全部」行不可删）；非空 disabled + tooltip。 */
  deletable?: { canDelete: boolean; onDelete: () => void };
}

/**
 * 行内操作（重命名 / 删除）出现时，人数徽标让位：悬停时，或键盘聚焦到行内按钮时。
 * 聚焦只看行内按钮（data-rail-action），不用 group-focus-within——行本身获得焦点（含鼠标点选后）
 * 时行内按钮并不出现，徽标不该跟着消失。
 */
const YIELD_TO_INLINE_ACTIONS =
  "transition-opacity group-hover/rail:opacity-0 group-has-[[data-rail-action]:focus-visible]/rail:opacity-0";

function RailItem({ active, label, count, onClick, editable, deletable }: RailItemProps) {
  const hasInlineActions = editable || deletable;

  return (
    <div className="group/rail relative">
      <button
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={cx(
          "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-short focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
          active
            ? "bg-ember-500/12 font-medium text-ember-text"
            : "text-fg-muted hover:bg-surface-2 hover:text-fg",
        )}
      >
        {active && (
          <span
            aria-hidden
            className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-ember-500"
          />
        )}
        <span className="flex-1 truncate">{label}</span>
        <span
          className={cx(
            "shrink-0 tabular-nums text-2xs",
            hasInlineActions ? YIELD_TO_INLINE_ACTIONS : "",
            active ? "text-ember-text/70" : "text-fg-subtle",
          )}
        >
          {count}
        </span>
      </button>

      {editable && (
        <button
          type="button"
          onClick={editable.onRename}
          data-rail-action
          title="重命名二级团队"
          aria-label="重命名二级团队"
          className="absolute inset-y-1 right-8 flex w-7 items-center justify-center rounded-md text-fg-subtle opacity-0 transition-opacity hover:bg-surface-2 hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 group-hover/rail:opacity-100"
        >
          <Pencil size={13} strokeWidth={1.85} />
        </button>
      )}

      {deletable && (
        <button
          type="button"
          disabled={!deletable.canDelete}
          onClick={deletable.onDelete}
          data-rail-action
          title={deletable.canDelete ? "删除二级团队" : "请先清空该二级团队下的成员"}
          aria-label="删除二级团队"
          className="absolute inset-y-1 right-1 flex w-7 items-center justify-center rounded-md text-error opacity-0 transition-opacity hover:bg-error/10 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/40 disabled:cursor-not-allowed disabled:text-fg-subtle disabled:hover:bg-transparent group-hover/rail:opacity-100"
        >
          <Trash2 size={13} strokeWidth={1.85} />
        </button>
      )}
    </div>
  );
}

/**
 * 左侧二级团队选择 rail（取代旧的横向发光 toggle）：竖排实心激活态，暗色友好、可扩展。
 * 「全部」聚合行（一级全员）置顶且不可删；各二级行 hover 露删（非空 disabled + tooltip，
 * 对齐后端 ADR-6 前置）。底部「创建二级团队」仅 can_manage 露出。
 */
export function SecondaryTeamRail({
  primaryMemberCount,
  secondaryTeams,
  selectedSecondaryId,
  canManage,
  onSelectSecondary,
  onCreateSecondary,
  onRenameSecondary,
  onDeleteSecondary,
}: Props) {
  return (
    <div className="flex shrink-0 flex-col md:w-56">
      <div className="flex h-11 items-center border-b border-border px-4">
        <TeamLabel icon={Layers} label="二级团队" count={secondaryTeams.length} />
      </div>

      <nav aria-label="二级团队" className="flex flex-col gap-0.5 p-2">
        <RailItem
          active={selectedSecondaryId === "all"}
          label="全部"
          count={primaryMemberCount}
          onClick={() => onSelectSecondary("all")}
        />

        {secondaryTeams.map((s) => (
          <RailItem
            key={s.id}
            active={selectedSecondaryId === s.id}
            label={s.name}
            count={s.member_count}
            onClick={() => onSelectSecondary(s.id)}
            editable={canManage ? { onRename: () => onRenameSecondary(s.id) } : undefined}
            deletable={
              canManage
                ? { canDelete: s.member_count === 0, onDelete: () => onDeleteSecondary(s.id) }
                : undefined
            }
          />
        ))}

        {canManage && (
          <button
            type="button"
            onClick={onCreateSecondary}
            className="mt-1 flex items-center gap-1.5 rounded-lg border border-dashed border-border px-2.5 py-2 text-xs text-fg-muted transition-colors hover:border-ember-500/50 hover:bg-ember-500/[0.06] hover:text-ember-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            <Plus size={13} strokeWidth={2} aria-hidden />
            创建二级团队
          </button>
        )}
      </nav>
    </div>
  );
}
