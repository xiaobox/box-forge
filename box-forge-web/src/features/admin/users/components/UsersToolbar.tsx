import { Fragment } from "react";
import { Building2, Network } from "lucide-react";
import type { UserRole } from "../../../../lib/types";
import {
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  ToggleGroup,
} from "../../../../shared/components/forge";
import type { PrimaryTeamNode } from "../../teams/types";
import { ROLE_LABEL } from "../roleBadge";

export type RoleFilter = UserRole | "all";
export type TeamFilter = string | "all";

interface Props {
  search: string;
  onSearchChange: (v: string) => void;
  role: RoleFilter;
  onRoleChange: (v: RoleFilter) => void;
  team: TeamFilter;
  onTeamChange: (v: TeamFilter) => void;
  primaryTeams: PrimaryTeamNode[];
}

const ROLE_OPTIONS: Array<{ value: RoleFilter; label: string }> = [
  { value: "all", label: "全部" },
  ...(["system_admin", "team_admin", "member"] as const).map((value) => ({
    value,
    label: ROLE_LABEL[value],
  })),
];

function teamFilterLabel(team: TeamFilter, primaryTeams: PrimaryTeamNode[]): string {
  if (team === "all") return "全部团队";
  for (const primary of primaryTeams) {
    if (primary.id === team) return `${primary.name} · 全部成员`;
    const secondary = primary.secondary_teams.find((item) => item.id === team);
    if (secondary) return `${primary.name} · ${secondary.name}`;
  }
  return "全部团队";
}

export function UsersToolbar({
  search,
  onSearchChange,
  role,
  onRoleChange,
  team,
  onTeamChange,
  primaryTeams,
}: Props) {
  const selectedTeamLabel = teamFilterLabel(team, primaryTeams);

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="relative max-w-xs flex-1">
        <SearchInput
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="搜索成员姓名 / 飞书 ID"
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <ToggleGroup
          value={role}
          onValueChange={onRoleChange}
          options={ROLE_OPTIONS}
          ariaLabel="按角色筛选"
          className="self-start"
        />

        <Select value={team} onValueChange={onTeamChange}>
          <SelectTrigger aria-label="按团队筛选" className="h-9 w-full sm:w-[220px]">
            <span className="truncate">{selectedTeamLabel}</span>
          </SelectTrigger>
          <SelectContent className="w-[320px] max-w-[calc(100vw-32px)]">
            <SelectItem value="all" className="py-2.5">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-medium">全部团队</span>
                <span className="text-xs text-fg-subtle">不限制团队归属</span>
              </span>
            </SelectItem>
            {primaryTeams.map((primary, index) => (
              <Fragment key={primary.id}>
                <SelectSeparator className={index === 0 ? "my-1" : "my-1.5"} />
                <SelectItem
                  value={primary.id}
                  textValue={`${primary.name} · 全部成员`}
                  className="py-2.5"
                >
                  <span className="flex min-w-0 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-ember-500/10 text-ember-text"
                    >
                      <Building2 size={15} strokeWidth={1.8} />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate font-medium">{primary.name}</span>
                      <span className="text-xs text-fg-subtle">一级团队 · 全部成员</span>
                    </span>
                  </span>
                </SelectItem>
                {primary.secondary_teams.map((secondary) => (
                  <SelectItem
                    key={secondary.id}
                    value={secondary.id}
                    textValue={`${primary.name} · ${secondary.name}`}
                    className="py-2.5 pl-7"
                  >
                    <span className="flex min-w-0 items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-fg-subtle"
                      >
                        <Network size={15} strokeWidth={1.8} />
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate">{secondary.name}</span>
                        <span className="text-xs text-fg-subtle">二级团队 · {primary.name}</span>
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </Fragment>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
