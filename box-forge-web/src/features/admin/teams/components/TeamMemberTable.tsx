import { useId, useRef, useState } from "react";
import { ShieldCheck, UserMinus, Users } from "lucide-react";
import { Badge, Button, EmptyState } from "../../../../shared/components/forge";
import { roleLabel } from "../../../auth/roles";
import type { Role } from "../../../auth/roles";
import type { TeamMember } from "../types";
import { useAuthStore } from "../../../auth/store";
import { UserFeatureAccessDialog } from "../../feature-access/UserFeatureAccessDialog";
import { TeamLabel } from "./TeamLabel";

interface Props {
  members: TeamMember[];
  /** secondary_team_id → 二级团队名，用于「全部」视图给每行打二级标签。 */
  secondaryNameById: Record<string, string>;
  /** 仅「全部」聚合视图展示二级团队列；选中具体二级时全员同属一队，列冗余故隐藏。 */
  showSecondary?: boolean;
  canManage: boolean;
  onRemove: (userId: string) => void;
}

function Avatar({ member }: { member: TeamMember }) {
  if (member.avatar_url) {
    return (
      <img
        src={member.avatar_url}
        alt=""
        className="h-9 w-9 shrink-0 rounded-full border border-border object-cover"
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-3 text-sm font-semibold text-fg-muted"
    >
      {member.initials ?? member.name.slice(0, 1)}
    </span>
  );
}

/** 范围由团队树决定；停用成员不在 team_admin 可查询范围内。 */
function MemberFeatureAccess({ member }: { member: TeamMember }) {
  const role = useAuthStore(s => s.user?.role);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const disabledReasonId = useId();
  if (role !== "system_admin" && role !== "team_admin") return null;
  const disabled = role === "team_admin" && member.status === "disabled";
  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={`${member.name} 的功能权限`}
        aria-describedby={disabled ? disabledReasonId : undefined}
        iconLeft={<ShieldCheck size={14} strokeWidth={1.75} />}
        className="h-8 px-2 text-xs"
        onClick={() => setOpen(true)}
      >
        功能权限
      </Button>
      {disabled && <span id={disabledReasonId} className="text-2xs text-fg-subtle">成员已停用</span>}
      <UserFeatureAccessDialog
        open={open && !disabled}
        onOpenChange={setOpen}
        userId={member.id}
        userName={member.name}
        returnFocusRef={triggerRef}
      />
    </div>
  );
}

/**
 * 当前选中范围的成员表（全部 = 一级全员 / 某二级 = 仅该二级）。嵌在选中团队面板内，
 * 故不自带外边框——以分隔线分行，对齐 UsersTable 行范式。
 * 头像 + 名 + 角色徽章 + 飞书 ID 副标识（区分同名）+ 二级标签（仅全部视图）+ 功能权限 + 移出（hover 浮现）。
 * 移出会改变成员归属 → onRemove 由父层弹二次确认（ConfirmDialog），本组件只负责触发。
 */
export function TeamMemberTable({
  members,
  secondaryNameById,
  showSecondary = true,
  canManage,
  onRemove,
}: Props) {
  const header = (
    <div className="flex h-11 items-center border-b border-border px-4">
      <TeamLabel icon={Users} label="成员" count={members.length} />
    </div>
  );

  if (members.length === 0) {
    return (
      <div className="flex flex-col">
        {header}
        <div className="px-4 py-12">
          <EmptyState
            title="暂无成员"
            description={canManage ? "用「批量添加成员」把未分配团队的同事编进来。" : "这个团队还没有成员。"}
            className="border-0 bg-transparent py-0"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {header}
      <ul className="flex flex-col divide-y divide-border">
      {members.map((member) => {
        const badge = roleLabel(member.role as Role);
        const secondaryName = member.secondary_team_id
          ? secondaryNameById[member.secondary_team_id]
          : undefined;
        return (
          <li
            key={member.id}
            className="group relative flex items-center gap-3.5 px-4 py-3 transition-colors duration-instant hover:bg-surface-2"
          >
            <Avatar member={member} />

            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-medium text-fg">
                <span className="truncate" title={member.name}>
                  {member.name}
                </span>
                {badge && (
                  <Badge variant="forge" className="shrink-0 px-2 py-0.5 text-2xs">
                    {badge}
                  </Badge>
                )}
              </p>
              <p
                className="mt-0.5 truncate text-xs text-fg-subtle"
                title={member.email ?? member.feishu_open_id}
              >
                {member.email ?? member.feishu_open_id}
              </p>
            </div>

            {showSecondary && secondaryName && (
              <span
                className="hidden w-32 shrink-0 truncate text-right text-xs text-fg-muted md:inline-block"
                title={secondaryName}
              >
                {secondaryName}
              </span>
            )}

            <MemberFeatureAccess member={member} />

            {canManage && (
              <div className="flex shrink-0 items-center rounded-lg bg-surface-3 px-1 opacity-0 shadow-elev-1 ring-1 ring-border transition-opacity duration-instant group-hover:opacity-100 focus-within:opacity-100">
                <Button
                  type="button"
                  onClick={() => onRemove(member.id)}
                  variant="ghost"
                  size="sm"
                  iconLeft={<UserMinus size={14} strokeWidth={1.75} />}
                  className="h-8 px-2 text-xs hover:bg-error/10 hover:text-error focus-visible:ring-error/40"
                >
                  移出团队
                </Button>
              </div>
            )}
          </li>
        );
      })}
      </ul>
    </div>
  );
}
