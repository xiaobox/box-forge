import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Pencil, SquarePen, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

const ITEM_CLASS =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs outline-none transition-colors duration-instant";

function Item({ icon, label, danger = false, onSelect }: { icon: ReactNode; label: string; danger?: boolean; onSelect: () => void }) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={ITEM_CLASS + (danger ? " text-error data-[highlighted]:bg-error/10" : " text-fg data-[highlighted]:bg-surface-2")}
    >
      <span className="shrink-0">{icon}</span>
      <span>{label}</span>
    </DropdownMenu.Item>
  );
}

interface Props {
  title: string;
  onEdit: () => void;
  onRename: () => void;
  onDelete: () => void;
}

/** 模版行尾「⋯」：编辑 / 重命名 / 删除收在这里，操作列宽与锁图标相同（同用户管理 UserRowActions 的写法）。 */
export function TemplateRowActions({ title, onEdit, onRename, onDelete }: Props) {
  // 受控 open + 触发器 onClick 切换：Radix 默认在 pointerdown 切换，真实浏览器里会 pointerdown 开 + click 关
  const [open, setOpen] = useState(false);
  return (
    // modal={false}：行内菜单不锁滚动、不把整表 aria-hidden
    <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`${title} 的更多操作`}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setOpen((o) => !o)}
          className="flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 data-[state=open]:bg-surface-2 data-[state=open]:text-fg"
        >
          <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-36 rounded-lg border border-border/60 bg-surface p-1 shadow-elev-2">
          <Item icon={<SquarePen size={14} strokeWidth={1.75} />} label="编辑" onSelect={onEdit} />
          <Item icon={<Pencil size={14} strokeWidth={1.75} />} label="重命名" onSelect={onRename} />
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <Item icon={<Trash2 size={14} strokeWidth={1.75} />} label="删除" danger onSelect={onDelete} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
