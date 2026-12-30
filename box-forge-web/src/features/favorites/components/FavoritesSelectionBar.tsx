import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, FolderInput, X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useCollections } from "../hooks/useCollections";
import { FAVORITES_SELECTION_CAP } from "../hooks/useFavoritesSelection";

interface Props {
  count: number;
  capBlocked?: boolean;
  onMove: (collectionId: string) => void;
  onCancel: () => void;
}

/**
 * 多选态下底部 fixed 浮窗:「已选 N · 移动到 [夹 ▾] · 取消」。portal 到 body 浮在
 * 内容之上。受控 open 触发器走 onClick(Radix 默认只在 pointerdown 切,jsdom 测得到)。
 * 选满上限时常驻提示;capBlocked(刚有一次选择被上限拒绝)时同句转 error 强调。
 */
export function FavoritesSelectionBar({
  count,
  capBlocked = false,
  onMove,
  onCancel,
}: Props) {
  const { data: collections } = useCollections();
  const [open, setOpen] = useState(false);
  const noneSelected = count === 0;
  const atCap = count >= FAVORITES_SELECTION_CAP;

  const bar = (
    <div
      role="region"
      aria-label="批量移动"
      className="fixed inset-x-0 bottom-6 z-40 mx-auto flex w-fit items-center gap-3 rounded-full border border-fg-subtle/30 bg-bg/95 px-4 py-2.5 shadow-elev-3 backdrop-blur-xl"
    >
      <span className="text-xs font-medium text-fg" aria-live="polite">
        已选 <span className="tabular-nums text-ember-text">{count}</span> 张
      </span>
      {atCap && (
        <span
          role="status"
          className={
            "text-2xs " +
            (capBlocked ? "font-medium text-error" : "text-fg-subtle")
          }
        >
          已达单次上限 {FAVORITES_SELECTION_CAP} 张
        </span>
      )}
      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="移动到收藏夹"
            disabled={noneSelected}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-full bg-ember-500 px-3.5 py-1.5 text-2xs font-semibold text-fg-on-ember transition-colors duration-instant hover:bg-ember-600 disabled:opacity-40 disabled:hover:bg-ember-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            <FolderInput size={12} strokeWidth={2} />
            移动到
            <ChevronDown size={12} strokeWidth={2} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="center"
            side="top"
            sideOffset={8}
            className="z-50 min-w-[176px] rounded-lg border border-border/60 bg-surface p-1 shadow-elev-2"
          >
            {(collections ?? []).map((c) => (
              <DropdownMenu.Item
                key={c.id}
                onSelect={() => onMove(c.id)}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-fg outline-none data-[highlighted]:bg-surface-2"
              >
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 tabular-nums text-[10px] text-fg-subtle">
                  {c.item_count}
                </span>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <button
        type="button"
        onClick={onCancel}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-2xs font-medium text-fg-muted transition-colors duration-instant hover:text-fg focus-visible:outline-none focus-visible:underline"
      >
        <X size={11} strokeWidth={1.85} />
        取消
      </button>
    </div>
  );

  return createPortal(bar, document.body);
}
