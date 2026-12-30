import { CheckSquare, Square, X } from "lucide-react";
import { SELECTION_HARD_CAP } from "../hooks/useLibrarySelection";

interface Props {
  selectionMode: boolean;
  selectedCount: number;
  capBlocked?: boolean;
  visibleIds: string[];
  isAllVisibleSelected: boolean;
  onEnter: () => void;
  onExit: () => void;
  onSelectAllVisible: () => void;
  onDeselectAllVisible: () => void;
}

/**
 * 选择模式切换 + 全选可见 chip。挂在 LibraryFilters 同行,默认态只显示「选择」按钮,
 * 进入选择态后切换为「已选 N · 全选可见 · 完成」三个 chip。
 */
export function SelectionToolbar({
  selectionMode,
  selectedCount,
  capBlocked = false,
  visibleIds,
  isAllVisibleSelected,
  onEnter,
  onExit,
  onSelectAllVisible,
  onDeselectAllVisible,
}: Props) {
  if (!selectionMode) {
    return (
      <button
        type="button"
        onClick={onEnter}
        className="inline-flex items-center gap-1.5 rounded-full border border-fg-subtle/30 bg-bg/60 px-3 py-1.5 text-2xs font-medium text-fg-muted backdrop-blur-md transition-colors hover:bg-bg/80 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50"
      >
        <CheckSquare size={12} strokeWidth={1.85} />
        选择
      </button>
    );
  }

  const allSelected = isAllVisibleSelected && visibleIds.length > 0;

  return (
    <div
      role="region"
      aria-label="批量选择工具栏"
      className="inline-flex items-center gap-2 rounded-full border border-ember-500/40 bg-ember-500/10 px-3 py-1.5 text-2xs"
    >
      <span className="font-medium text-ember-text">已选 {selectedCount}</span>
      {selectedCount >= SELECTION_HARD_CAP && (
        <span
          role="status"
          className={capBlocked ? "font-medium text-error" : "text-fg-subtle"}
        >
          已达上限
        </span>
      )}
      <span aria-hidden className="h-3 w-px bg-fg-subtle/30" />
      <button
        type="button"
        onClick={allSelected ? onDeselectAllVisible : onSelectAllVisible}
        disabled={visibleIds.length === 0}
        className="inline-flex items-center gap-1 text-fg-muted transition-colors hover:text-fg disabled:opacity-40 focus-visible:outline-none focus-visible:underline"
      >
        {allSelected ? <CheckSquare size={11} /> : <Square size={11} />}
        {allSelected ? "取消全选" : `全选可见 (${visibleIds.length})`}
      </button>
      <span aria-hidden className="h-3 w-px bg-fg-subtle/30" />
      <button
        type="button"
        onClick={onExit}
        className="inline-flex items-center gap-1 text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:underline"
      >
        <X size={11} strokeWidth={1.85} />
        完成
      </button>
    </div>
  );
}
