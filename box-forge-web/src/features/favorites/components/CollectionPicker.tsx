import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, FolderOpen } from "lucide-react";
import { useState } from "react";
import { useCollections } from "../hooks/useCollections";
import { useFavorites } from "../hooks/useFavorites";
import { useMoveFavorite } from "../hooks/useMoveFavorite";

/** 预览弹层里的「收藏在：<夹> ▾」下拉，选夹即把这张移到该夹。仅已收藏时渲染。 */
export function CollectionPicker({
  assetId,
  className = "",
}: {
  assetId: string;
  className?: string;
}) {
  const currentId = useFavorites().get(assetId);
  const { data: collections } = useCollections();
  const { move } = useMoveFavorite();
  // 受控 open：触发器走 onClick 切换（Radix 默认只在 pointerdown 切换，弹层在
  // Dialog/Lightbox 里嵌套时更稳）。pointerdown preventDefault 抑制 Radix 自带的
  // pointerdown 切换，避免真实浏览器里 pointerdown 开 + click 关 的双切换。
  const [open, setOpen] = useState(false);
  if (currentId === undefined) return null;

  const current = collections?.find((c) => c.id === currentId);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label="收藏在"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setOpen((o) => !o)}
          className={
            "inline-flex min-w-0 max-w-[13rem] items-center gap-1 rounded-md bg-surface-2/70 px-2 py-1 text-2xs text-fg-muted transition-colors duration-instant hover:bg-surface-3 hover:text-fg " +
            className
          }
        >
          <FolderOpen size={12} strokeWidth={1.75} className="shrink-0" />
          <span className="min-w-0 truncate">
            收藏在：{current?.name ?? "默认收藏夹"}
          </span>
          <ChevronDown size={12} strokeWidth={1.75} className="shrink-0" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-[60] min-w-[160px] rounded-lg border border-border/60 bg-surface p-1 shadow-elev-2"
        >
          {(collections ?? []).map((c) => (
            <DropdownMenu.Item
              key={c.id}
              onSelect={() => {
                if (c.id !== currentId) move({ assetId, collectionId: c.id });
              }}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-fg outline-none data-[highlighted]:bg-surface-2"
            >
              <span className="truncate">{c.name}</span>
              {c.id === currentId && <Check size={13} strokeWidth={2} className="text-ember-400" />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
