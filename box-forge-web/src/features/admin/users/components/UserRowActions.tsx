import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Ban, MoreHorizontal, RotateCcw, ShieldCheck, Shuffle, UserCog } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { UserFeatureAccessDialog } from "../../feature-access/UserFeatureAccessDialog";
import type { UserAdminItem } from "../../../../lib/types";

interface Props {
  user: UserAdminItem;
  /** 本人：角色/团队仍可改，但不能停用自己（后端同样拦截）。 */
  isSelf: boolean;
  onChangeRole: (user: UserAdminItem) => void;
  onChangeTeam: (user: UserAdminItem) => void;
  onDisable: (user: UserAdminItem) => void;
  onEnable: (user: UserAdminItem) => void;
}

// 文字色不进基类：与 danger 的 text-error 同属性时，胜负由样式表顺序决定而非
// class 串顺序，写进基类会静默压掉红色。两档互斥拼接。
const ITEM_CLASS =
  "flex w-full cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-xs outline-none transition-colors duration-instant data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60";

function MenuItem({
  icon,
  label,
  hint,
  danger = false,
  disabled = false,
  onSelect,
}: {
  icon: ReactNode;
  label: string;
  /** 常驻小字，把后果讲在眼前——胜过要悬停两秒才出现的原生 tooltip。 */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={
        ITEM_CLASS +
        (danger
          ? " text-error data-[highlighted]:bg-error/10"
          : " text-fg data-[highlighted]:bg-surface-2")
      }
    >
      <span className="mt-px shrink-0">{icon}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span>{label}</span>
        {hint && <span className="text-2xs leading-snug text-fg-subtle">{hint}</span>}
      </span>
    </DropdownMenu.Item>
  );
}

/**
 * 用户行尾的「更多操作」菜单。行尾恒一个触发器：可用操作随权限/状态变化，
 * 但列宽不变——不必再用隐形按钮撑宽来保持右侧列对齐。
 */
export function UserRowActions({
  user,
  isSelf,
  onChangeRole,
  onChangeTeam,
  onDisable,
  onEnable,
}: Props) {
  // 受控 open + 触发器 onClick 切换（同 CollectionPicker）：Radix 默认只在 pointerdown
  // 切换，真实浏览器里会出现 pointerdown 开 + click 关的双切换。
  const [open, setOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      {/* 非 modal 菜单保留表格的滚动与读屏上下文。 */}
      <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            ref={triggerRef}
            type="button"
            aria-label={`${user.display_name} 的更多操作`}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setOpen((o) => !o)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle transition-colors duration-instant group-hover:text-fg-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 data-[state=open]:bg-surface-2 data-[state=open]:text-fg"
          >
            <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-50 min-w-[184px] rounded-lg border border-border/60 bg-surface p-1 shadow-elev-2"
          >
            <MenuItem
              icon={<UserCog size={14} strokeWidth={1.75} />}
              label="改角色"
              onSelect={() => onChangeRole(user)}
            />
            <MenuItem
              icon={<Shuffle size={14} strokeWidth={1.75} />}
              label="改团队"
              onSelect={() => onChangeTeam(user)}
            />
            <MenuItem
              icon={<ShieldCheck size={14} strokeWidth={1.75} />}
              label="功能权限"
              onSelect={() => setPermissionsOpen(true)}
            />

            <DropdownMenu.Separator className="my-1 h-px bg-border" />

            {user.status === "disabled" ? (
              <MenuItem
                icon={<RotateCcw size={14} strokeWidth={1.75} />}
                label="启用"
                hint="此前的 CLI token 不会恢复，需重新创建"
                onSelect={() => onEnable(user)}
              />
            ) : (
              <MenuItem
                icon={<Ban size={14} strokeWidth={1.75} />}
                label="停用"
                hint={isSelf ? "不能停用自己的账号" : undefined}
                danger={!isSelf}
                disabled={isSelf}
                onSelect={isSelf ? undefined : () => onDisable(user)}
              />
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <UserFeatureAccessDialog
        open={permissionsOpen}
        onOpenChange={setPermissionsOpen}
        userId={user.id}
        userName={user.display_name}
        returnFocusRef={triggerRef}
      />
    </>
  );
}
