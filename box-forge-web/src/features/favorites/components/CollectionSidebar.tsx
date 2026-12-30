import { Check, FolderPlus, Pencil, Plus, Star, Trash2, X } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../../../lib/api";
import type { Collection } from "../types";
import { useCollections } from "../hooks/useCollections";
import { useCollectionMutations } from "../hooks/useCollectionMutations";

interface Props {
  activeId: string | undefined;
  onSelect: (id: string | undefined) => void;
}

function errorText(e: unknown): string {
  if (e instanceof ApiError && typeof e.body === "string" && e.body.trim()) {
    return e.body.length > 80 ? "操作失败，请重试" : e.body;
  }
  return "操作失败，请重试";
}

const rowBase =
  "group/row flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors duration-instant";
const rowActive = "bg-surface-2 text-fg";
const rowIdle = "text-fg-muted hover:bg-surface-2/60 hover:text-fg";

export function CollectionSidebar({ activeId, onSelect }: Props) {
  const { data: collections } = useCollections();
  const { create, rename, remove } = useCollectionMutations();

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [creating, setCreating] = useState(false);
  const [createValue, setCreateValue] = useState("");

  const startRename = (c: Collection) => {
    setRenamingId(c.id);
    setRenameValue(c.name);
    rename.reset();
  };
  const commitRename = (id: string) => {
    const name = renameValue.trim();
    if (name) rename.mutate({ id, name });
    setRenamingId(null);
  };
  const commitCreate = () => {
    const name = createValue.trim();
    if (!name) {
      setCreating(false);
      return;
    }
    create.mutate(name, {
      onSuccess: () => {
        setCreateValue("");
        setCreating(false);
      },
    });
  };

  return (
    <nav aria-label="收藏夹" className="flex w-full flex-col gap-0.5">
      <button
        type="button"
        aria-current={activeId === undefined}
        onClick={() => onSelect(undefined)}
        className={rowBase + " " + (activeId === undefined ? rowActive : rowIdle)}
      >
        <span className="flex-1 text-left font-medium">全部收藏</span>
      </button>

      {(collections ?? []).map((c) => {
        const active = activeId === c.id;
        if (renamingId === c.id) {
          return (
            <div key={c.id} className={rowBase + " " + (active ? rowActive : "text-fg")}>
              {c.is_default && <Star size={13} strokeWidth={2} className="shrink-0 text-ember-400" />}
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={() => commitRename(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename(c.id);
                  if (e.key === "Escape") setRenamingId(null);
                }}
                className="w-full rounded-md border border-border bg-surface-3 px-2 py-1 text-sm text-fg outline-none focus:border-ember-400"
              />
            </div>
          );
        }
        return (
          <div key={c.id} className="flex flex-col">
            <button
              type="button"
              aria-current={active}
              onClick={() => onSelect(c.id)}
              className={rowBase + " " + (active ? rowActive : rowIdle)}
            >
              {c.is_default ? (
                <Star
                  size={13}
                  strokeWidth={2}
                  className={"shrink-0 " + (active ? "text-ember-text" : "text-ember-400/70")}
                />
              ) : (
                <span className="w-0 shrink-0" />
              )}
              <span className="flex-1 truncate text-left">{c.name}</span>
              {!c.is_default && (
                <span className="flex items-center gap-0.5 opacity-0 transition-opacity duration-instant group-hover/row:opacity-100">
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label="重命名"
                    onClick={(e) => {
                      e.stopPropagation();
                      startRename(c);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                        startRename(c);
                      }
                    }}
                    className="grid size-5 place-items-center rounded text-fg-subtle hover:bg-surface-3 hover:text-fg"
                  >
                    <Pencil size={12} strokeWidth={2} />
                  </span>
                  <span
                    role="button"
                    tabIndex={c.item_count > 0 ? -1 : 0}
                    aria-label="删除"
                    aria-disabled={c.item_count > 0}
                    title={c.item_count > 0 ? "先移走作品" : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (c.item_count === 0) remove.mutate(c.id);
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === "Enter" || e.key === " ") && c.item_count === 0) {
                        e.stopPropagation();
                        remove.mutate(c.id);
                      }
                    }}
                    className={
                      "grid size-5 place-items-center rounded " +
                      (c.item_count > 0
                        ? "cursor-not-allowed text-fg-subtle/40"
                        : "text-fg-subtle hover:bg-error/10 hover:text-error")
                    }
                  >
                    <Trash2 size={12} strokeWidth={2} />
                  </span>
                </span>
              )}
              <span className="ml-1 shrink-0 text-xs tabular-nums text-fg-subtle">{c.item_count}</span>
            </button>
          </div>
        );
      })}

      {(rename.isError || remove.isError) && (
        <p className="px-2.5 py-1 text-2xs text-error">
          {errorText(rename.error ?? remove.error)}
        </p>
      )}

      <div className="mt-1.5 border-t border-border/60 pt-1.5">
        {creating ? (
          <div className="flex items-center gap-2 px-2.5 py-1.5">
            <FolderPlus size={14} strokeWidth={2} className="shrink-0 text-fg-subtle" />
            <input
              autoFocus
              value={createValue}
              placeholder="收藏夹名称"
              onChange={(e) => setCreateValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitCreate();
                if (e.key === "Escape") {
                  setCreateValue("");
                  setCreating(false);
                }
              }}
              className="w-full rounded-md border border-border bg-surface-3 px-2 py-1 text-sm text-fg outline-none focus:border-ember-400"
            />
            <button
              type="button"
              aria-label="确认新建"
              onClick={commitCreate}
              className="grid size-6 shrink-0 place-items-center rounded text-ember-400 hover:bg-surface-3"
            >
              <Check size={14} strokeWidth={2} />
            </button>
            <button
              type="button"
              aria-label="取消"
              onClick={() => {
                setCreateValue("");
                setCreating(false);
              }}
              className="grid size-6 shrink-0 place-items-center rounded text-fg-subtle hover:bg-surface-3 hover:text-fg"
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              create.reset();
              setCreating(true);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg-muted transition-colors duration-instant hover:bg-surface-2/60 hover:text-fg"
          >
            <Plus size={14} strokeWidth={2} className="shrink-0" />
            新建
          </button>
        )}
        {create.isError && (
          <p className="px-2.5 py-1 text-2xs text-error">{errorText(create.error)}</p>
        )}
      </div>
    </nav>
  );
}
