import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Ellipsis, ExternalLink, Pencil, SquarePen, Trash2 } from "lucide-react";
import { useRef, useState, type Ref } from "react";
import { useNavigate } from "react-router-dom";
import { IconButton } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { templateEditPath } from "../../../shared/generations/routes";
import { MENU_CONTENT_CLASS, MENU_ITEM_CLASS } from "../home/menuStyles";
import type { CanvasTemplateListItem } from "../types";

interface Props {
  item: CanvasTemplateListItem;
  onRename: (item: CanvasTemplateListItem) => void;
  onDelete: (item: CanvasTemplateListItem) => void;
  /** 「⋯」按钮：从它打开的弹窗关上后，把焦点送回这里（TemplateLibrarySection）。 */
  triggerRef?: Ref<HTMLButtonElement>;
}

/**
 * 模版卡片右上角「⋯」（spec §8.1）：编辑（4b，进模版编辑器）、重命名、打开源画布（源画布还在且是自己的才有）、删除。只放在能维护的卡片上
 * （自己的模版；系统管理员看系统模版）。平时淡出，悬停卡片、键盘聚焦、菜单开着时出现（同侧栏行的「更多」）。
 */
export function TemplateCardMenu({ item, onRename, onDelete, triggerRef }: Props) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  // 从菜单打开了弹窗：焦点要留在弹窗里。弹窗盖上来时指针「离开」了菜单项，菜单默认会把焦点拉回自己；
  // 菜单收起时又默认把焦点还给「⋯」——两处都拦下，否则名称框拿不到焦点、最后掉到页面上
  const openedDialog = useRef(false);
  const openDialog = (action: (item: CanvasTemplateListItem) => void) => {
    openedDialog.current = true;
    action(item);
  };
  const keepDialogFocus = (event: { preventDefault: () => void }) => {
    if (openedDialog.current) event.preventDefault();
  };
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <IconButton
          size="sm"
          label={`「${item.title}」的更多操作`}
          ref={triggerRef}
          className={cx(
            "bg-surface/90 shadow-elev-1 backdrop-blur-sm transition-opacity duration-instant group-hover/card:opacity-100 focus-visible:opacity-100",
            open ? "opacity-100" : "opacity-0",
          )}
        >
          <Ellipsis size={14} />
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className={MENU_CONTENT_CLASS}
          onCloseAutoFocus={(event) => {
            keepDialogFocus(event);
            openedDialog.current = false;
          }}
        >
          <DropdownMenu.Item
            className={cx(MENU_ITEM_CLASS, "text-fg")}
            onSelect={() => navigate(templateEditPath(item.id))}
          >
            <SquarePen size={13} />
            编辑
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={cx(MENU_ITEM_CLASS, "text-fg")}
            onSelect={() => openDialog(onRename)}
            onPointerLeave={keepDialogFocus}
          >
            <Pencil size={13} />
            重命名
          </DropdownMenu.Item>
          {item.source_canvas_id && (
            <DropdownMenu.Item className={cx(MENU_ITEM_CLASS, "text-fg")} onSelect={() => navigate(`/canvas/${item.source_canvas_id}`)}>
              <ExternalLink size={13} />
              打开源画布
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={cx(MENU_ITEM_CLASS, "text-error")}
            onSelect={() => openDialog(onDelete)}
            onPointerLeave={keepDialogFocus}
          >
            <Trash2 size={13} />
            删除
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
