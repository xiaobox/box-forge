import { ArrowLeft } from "lucide-react";
import { LibraryViewToggle } from "../../../library/components/LibraryViewToggle";
import { ToggleGroup, type ToggleOption } from "../../../../shared/components/forge";
import { DisabledUserBadge } from "../../components/DisabledUserBadge";
import { UserWorkSwitcher, type WorkUser } from "./UserWorkSwitcher";

export type WorksView = "works" | "canvases";

const VIEW_OPTIONS: ToggleOption<WorksView>[] = [
  { value: "works", label: "作品" },
  { value: "canvases", label: "画布" },
];

function HeaderTag({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "role" | "team" | "neutral";
}) {
  const toneClass =
    tone === "role"
      ? "border-ember-500/25 bg-ember-500/10 text-ember-text"
      : tone === "team"
        ? "border-spark-500/20 bg-spark-500/10 text-spark-text"
        : "border-border bg-surface-2/55 text-fg-subtle";

  return (
    <span
      className={`inline-flex h-7 max-w-[220px] items-center rounded-md border px-2.5 text-xs font-medium ${toneClass}`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

function HeaderStat({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-surface-2 px-2 py-1 text-xs">
      <span className="text-fg-subtle">{label}</span>
      <span className="font-medium tabular-nums text-fg">{value.toLocaleString()}</span>
    </span>
  );
}

interface Props {
  displayName: string;
  initials: string;
  roleLabel: string;
  teamLabel: string | null;
  /** 正在看的成员已停用：页头标「已停用」。 */
  disabled?: boolean;
  users: WorkUser[];
  currentUserId: string;
  onUserSelect: (userId: string) => void;
  viewMode: "single" | "grouped";
  onViewModeChange: (mode: "single" | "grouped") => void;
  worksTotal: number;
  loadedCount: number;
  onBack: () => void;
  /** 「作品 / 画布」页签：只在画布管理员（canvas_admin）时出现（spec §10.4）。 */
  view: WorksView;
  onViewChange: (view: WorksView) => void;
  showViewSwitch: boolean;
  /** 切换器的搜索词，交给页面查范围内成员。 */
  onUserQueryChange?: (query: string) => void;
}

export function UserWorksHeader({
  displayName,
  initials,
  roleLabel,
  teamLabel,
  disabled = false,
  users,
  currentUserId,
  onUserSelect,
  viewMode,
  onViewModeChange,
  worksTotal,
  loadedCount,
  onBack,
  view,
  onViewChange,
  showViewSwitch,
  onUserQueryChange,
}: Props) {
  return (
    <div className="mx-auto max-w-[2160px] px-4 py-4 sm:px-8 xl:px-12">
      <h1 className="sr-only">{displayName} 的作品</h1>
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-1 text-sm text-fg-muted transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/35"
          >
            <ArrowLeft size={14} strokeWidth={2} />
            使用统计
          </button>
          <span aria-hidden className="h-8 w-px shrink-0 bg-border" />
          <div data-testid="switcher-meta" className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-2 text-xs font-semibold text-ember-text ring-1 ring-border"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <UserWorkSwitcher
                  users={users}
                  currentUserId={currentUserId}
                  onSelect={onUserSelect}
                  variant="identity"
                  onQueryChange={onUserQueryChange}
                />
                <HeaderTag tone="role">{roleLabel}</HeaderTag>
                <HeaderTag tone={teamLabel ? "team" : "neutral"}>
                  {teamLabel ?? "未分配团队"}
                </HeaderTag>
                {disabled && <DisabledUserBadge />}
              </div>
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 xl:justify-end">
          {showViewSwitch && (
            <ToggleGroup value={view} onValueChange={onViewChange} options={VIEW_OPTIONS} ariaLabel="查看作品或画布" size="sm" />
          )}
          {view === "works" && (
            <>
              <div data-testid="works-count-pill" className="flex shrink-0 items-center gap-2">
                <HeaderStat label="历史产出" value={worksTotal} />
                <HeaderStat label="当前加载" value={loadedCount} />
              </div>
              <div className="shrink-0">
                <LibraryViewToggle viewMode={viewMode} onChange={onViewModeChange} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
