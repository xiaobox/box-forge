import { Building2, Plus } from "lucide-react";
import type { PrimaryTeamNode } from "../types";
import { TeamLabel } from "./TeamLabel";

interface Props {
  teams: PrimaryTeamNode[];
  selectedId: string | null;
  /** 后端下发 = system_admin。控制建一级团队入口（删一级已移入选中团队面板头）。 */
  canCreatePrimary: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

/**
 * 横向一级团队选择器：点选高亮（ember-active），显示名 / 成员数 / 色点。
 * 纯切换控件——选中后下方面板呈现该团队的二级与成员。
 * 「创建一级团队」是同尺寸的虚线「添加位」卡片（等高同圆角，与实心团队卡同一排成体系），
 * 仅 system_admin 露出；高度与 loading skeleton（h-[70px]）对齐。
 */
export function PrimaryTeamCards({
  teams,
  selectedId,
  canCreatePrimary,
  onSelect,
  onCreate,
}: Props) {
  return (
    <section className="flex flex-col gap-2.5">
      <TeamLabel icon={Building2} label="一级团队" count={teams.length} />

      <div className="flex flex-wrap items-stretch gap-2.5">
        {teams.map((team) => {
          const active = team.id === selectedId;
          return (
            <button
              key={team.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(team.id)}
              className={
                "group flex min-h-[70px] min-w-[156px] items-center gap-3 rounded-xl border px-4 text-left transition-[background,border-color,box-shadow] duration-short ease-move focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 " +
                (active
                  ? "border-ember-500/45 bg-ember-500/10 shadow-elev-1"
                  : "border-border bg-surface-2 hover:border-border-strong hover:bg-surface-3")
              }
            >
              <span
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-fg-subtle ring-2 ring-bg/40"
                style={{ backgroundColor: team.color ?? undefined }}
              />
              <span className="min-w-0 flex-1">
                <span
                  className={
                    "block truncate text-sm font-semibold " +
                    (active ? "text-ember-text" : "text-fg")
                  }
                >
                  {team.name}
                </span>
                <span className="mt-0.5 block text-2xs text-fg-subtle">
                  <span className="tabular-nums text-fg-muted">{team.member_count}</span> 名成员
                </span>
              </span>
            </button>
          );
        })}

        {canCreatePrimary && (
          <button
            type="button"
            onClick={onCreate}
            className="group flex min-h-[70px] min-w-[156px] items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong text-sm font-medium text-fg-muted transition-colors duration-short hover:border-ember-500/50 hover:bg-ember-500/[0.06] hover:text-ember-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            <Plus size={16} strokeWidth={2} aria-hidden className="transition-transform duration-short group-hover:rotate-90" />
            创建一级团队
          </button>
        )}
      </div>
    </section>
  );
}
