import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Copy, Ellipsis, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { IconButton, Input } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { userMessage } from "../../../lib/userMessage";
import { useDuplicateCanvas, usePatchCanvas } from "../hooks/useCanvasMutations";
import { CANVAS_TITLE_MAX, nameProblem } from "../lib/nodeNames";
import type { CanvasListItem } from "../types";
import { MENU_CONTENT_CLASS, MENU_ITEM_CLASS } from "./menuStyles";
import { ROW_TITLE_FADE, ROW_TITLE_FADE_ON_REVEAL } from "./sidebarRowStyles";

/**
 * 行内改名：回车或失焦确认、Esc 取消。按下回车后、输入框卸载前还可能再收到一次失焦，
 * 用 `phase` 挡住（事件回调里读，拿不到还没重渲染的 isPending），不重复提交、也不把 Esc 放弃的名字存进去。
 * 没保存成功时留在输入框并说明原因，可改了再回车或 Esc 放弃。
 * `onDone(returnFocus)`：回车 / Esc 结束时把焦点还给这一行；点到别处失焦结束时不抢焦点。
 */
function RenameInput({ item, onDone }: { item: CanvasListItem; onDone: (returnFocus: boolean) => void }) {
  const [value, setValue] = useState(item.title);
  const phase = useRef<"editing" | "saving" | "closed">("editing");
  const patch = usePatchCanvas();
  const problem = nameProblem(value, CANVAS_TITLE_MAX);

  function close(returnFocus: boolean) {
    phase.current = "closed";
    onDone(returnFocus);
  }

  function confirm(returnFocus: boolean) {
    if (phase.current !== "editing") return;
    const next = value.trim();
    if (problem || next === item.title) return close(returnFocus);
    phase.current = "saving";
    patch.mutate(
      { id: item.id, body: { title: next } },
      {
        onSuccess: () => close(returnFocus),
        onError: () => {
          phase.current = "editing";
        },
      },
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) confirm(true);
    if (event.key === "Escape") close(true);
  }

  const failure = patch.isError ? userMessage(patch.error, "没有保存成功，请稍后再试") : null;

  return (
    <div className="px-1 py-0.5">
      <Input
        compact
        autoFocus
        aria-label="画布名称"
        data-canvas-rename=""
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setValue(e.target.value);
          if (patch.isError) patch.reset();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => confirm(false)}
      />
      {(problem || failure) && <p className="mt-1 px-1 text-2xs text-error">{problem ?? failure}</p>}
    </div>
  );
}

interface Props {
  item: CanvasListItem;
  /** 删除确认在侧栏层（行删掉后仍在），这里只报告要删哪一张。 */
  onRequestDelete: (item: CanvasListItem) => void;
  /** 登记这一行的链接，侧栏删除后据此把焦点落到相邻行。 */
  registerLink: (id: string, el: HTMLAnchorElement | null) => void;
}

export function SidebarRow({ item, onRequestDelete, registerLink }: Props) {
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const link = useRef<HTMLAnchorElement | null>(null);
  const refocusLink = useRef(false);
  const patch = usePatchCanvas();
  const duplicate = useDuplicateCanvas();
  const navigate = useNavigate();

  // 用键盘改完名（回车 / Esc）后，输入框换回链接，焦点还给这一行
  useEffect(() => {
    if (renaming || !refocusLink.current) return;
    refocusLink.current = false;
    link.current?.focus();
  }, [renaming]);

  if (renaming) {
    return (
      <RenameInput
        item={item}
        onDone={(returnFocus) => {
          refocusLink.current = returnFocus;
          setRenaming(false);
        }}
      />
    );
  }

  const failure = patch.isError
    ? userMessage(patch.error, "没有保存成功，请稍后再试")
    : duplicate.isError
      ? userMessage(duplicate.error, "没有复制成功，请稍后再试")
      : null;

  return (
    <div className="group/row">
      <div className="relative">
        <NavLink
          ref={(el) => {
            link.current = el;
            registerLink(item.id, el);
          }}
          to={`/canvas/${item.id}`}
          className={({ isActive }) =>
            cx(
              "flex h-9 items-center gap-2 rounded-md px-3 text-sm transition-colors duration-instant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500/40",
              // 三档互斥（同类颜色类并存时谁生效取决于样式表顺序）；菜单开着时鼠标已移到菜单上，行保持高亮，看得出菜单是哪一行的
              isActive
                ? "bg-surface-2 text-fg"
                : menuOpen
                  ? "bg-surface-2/60 text-fg"
                  : "text-fg-muted hover:bg-surface-2/60 hover:text-fg",
            )
          }
        >
          {item.pinned && <Pin size={12} strokeWidth={2} className="shrink-0 text-ember-text" aria-label="已置顶" />}
          <span
            className={cx("min-w-0 flex-1 truncate", menuOpen ? ROW_TITLE_FADE : ROW_TITLE_FADE_ON_REVEAL)}
            title={item.title}
          >
            {item.title}
          </span>
        </NavLink>
        {/* 悬停、键盘聚焦到这一行（链接或按钮）、菜单开着时显示：菜单不会挂在一个看不见的按钮上；鼠标点过的按钮不算键盘聚焦，移开就收起 */}
        <div
          className={cx(
            "absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 transition-opacity duration-instant group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100",
            menuOpen ? "opacity-100" : "opacity-0",
          )}
        >
          <IconButton
            size="sm"
            label={item.pinned ? "取消置顶" : "置顶"}
            onClick={() => {
              duplicate.reset();
              patch.mutate({ id: item.id, body: { pinned: !item.pinned } });
            }}
          >
            {item.pinned ? <PinOff size={13} /> : <Pin size={13} />}
          </IconButton>
          <DropdownMenu.Root modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenu.Trigger asChild>
              <IconButton size="sm" label="更多操作">
                <Ellipsis size={14} />
              </IconButton>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={4} className={MENU_CONTENT_CLASS}>
                <DropdownMenu.Item
                  className={cx(MENU_ITEM_CLASS, "text-fg")}
                  onSelect={() => {
                    setMenuOpen(false);
                    setRenaming(true);
                  }}
                >
                  <Pencil size={13} />
                  重命名
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className={cx(MENU_ITEM_CLASS, "text-fg")}
                  onSelect={() => {
                    patch.reset();
                    duplicate.mutate(item.id, { onSuccess: (copy) => navigate(`/canvas/${copy.id}`) });
                  }}
                >
                  <Copy size={13} />
                  复制
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-border" />
                <DropdownMenu.Item className={cx(MENU_ITEM_CLASS, "text-error")} onSelect={() => onRequestDelete(item)}>
                  <Trash2 size={13} />
                  删除
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>
      {failure && (
        <p role="alert" className="flex items-start justify-between gap-2 px-3 pb-1.5 pt-0.5 text-2xs text-error">
          <span className="min-w-0">{failure}</span>
          <button
            type="button"
            className="shrink-0 rounded-sm text-fg-subtle transition-colors duration-instant hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
            onClick={() => {
              patch.reset();
              duplicate.reset();
            }}
          >
            知道了
          </button>
        </p>
      )}
    </div>
  );
}
