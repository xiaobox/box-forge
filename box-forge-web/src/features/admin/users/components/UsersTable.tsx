import { Badge, EmptyState } from "../../../../shared/components/forge";
import type { UserAdminItem } from "../../../../lib/types";
import { ROLE_BADGE_VARIANT, ROLE_ICON, ROLE_LABEL } from "../roleBadge";
import { DisabledUserBadge } from "../../components/DisabledUserBadge";
import { UserRowActions } from "./UserRowActions";

interface Props {
  users: UserAdminItem[];
  currentUserId: string | null;
  onChangeRole: (user: UserAdminItem) => void;
  onChangeTeam: (user: UserAdminItem) => void;
  onDisable: (user: UserAdminItem) => void;
  onEnable: (user: UserAdminItem) => void;
}

function teamLabel(user: UserAdminItem): string | null {
  const secondary = user.secondary_teams[0];
  if (user.primary_team && secondary) return `${user.primary_team.name} · ${secondary.name}`;
  if (user.primary_team) return user.primary_team.name;
  if (secondary) return secondary.name;
  return null;
}

export function UsersTable({
  users,
  currentUserId,
  onChangeRole,
  onChangeTeam,
  onDisable,
  onEnable,
}: Props) {
  if (users.length === 0) {
    return (
      <EmptyState
        title="还没有成员登录过"
        description="成员首次用飞书登录后会自动出现在这里，再来给他们指派角色与团队。"
        className="rounded-lg border-border py-16"
      />
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border dark:bg-surface">
      {users.map((user) => {
        const team = teamLabel(user);
        const RoleIcon = ROLE_ICON[user.role];
        return (
          <li
            key={user.id}
            className={
              "group relative flex items-center gap-3.5 px-4 py-3.5 transition-colors duration-instant hover:bg-surface-2" +
              (user.status === "disabled" ? " opacity-60" : "")
            }
          >
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.display_name}
                className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
              />
            ) : (
              <div
                aria-hidden
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-3 text-sm font-semibold text-fg-muted"
              >
                {user.initials ?? user.display_name.trim().charAt(0) ?? "?"}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-fg" title={user.display_name}>
                {user.display_name}
              </p>
              <p className="mt-0.5 truncate text-xs text-fg-subtle" title={user.feishu_open_id}>
                {user.feishu_open_id}
              </p>
            </div>

            <Badge
              variant={ROLE_BADGE_VARIANT[user.role]}
              className="hidden shrink-0 gap-1 sm:inline-flex"
            >
              <RoleIcon size={12} strokeWidth={2} className="-ml-0.5" aria-hidden />
              {ROLE_LABEL[user.role]}
            </Badge>

            {user.status === "disabled" && <DisabledUserBadge />}

            <span
              className={
                "hidden w-40 shrink-0 truncate text-right text-xs md:inline-block " +
                (team ? "text-fg-muted" : "text-fg-subtle italic")
              }
              title={team ?? "未分配团队"}
            >
              {team ?? "未分配团队"}
            </span>

            <div className="flex shrink-0 items-center">
              <UserRowActions
                user={user}
                isSelf={user.id === currentUserId}
                onChangeRole={onChangeRole}
                onChangeTeam={onChangeTeam}
                onDisable={onDisable}
                onEnable={onEnable}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
