import { useCallback, useMemo, useState } from "react";

/** Max items per batch_delete call(后端 pydantic 也限 100,前端兜底防误操作)。 */
export const SELECTION_HARD_CAP = 100;

export interface LibrarySelection {
  selectionMode: boolean;
  selectedIds: ReadonlySet<string>;
  /** 上一次选择操作因撞到 SELECTION_HARD_CAP 被拒/截断;任何成功变更即复位。 */
  capBlocked: boolean;
  enterSelectionMode: () => void;
  exitSelectionMode: () => void;
  toggleSelected: (id: string) => void;
  selectAllVisible: (ids: string[]) => void;
  deselectAllVisible: (ids: string[]) => void;
  isAllVisibleSelected: (ids: string[]) => boolean;
  removeIds: (ids: string[]) => void;
}

// ids 与 capBlocked 合成单一 state:capBlocked 由每次选择操作同步派生,
// 拆两个 useState 会迫使 setter 在 updater 内部再 setState(非纯,StrictMode 重放不安全)。
interface SelectionState {
  ids: Set<string>;
  capBlocked: boolean;
}

const EMPTY: SelectionState = { ids: new Set(), capBlocked: false };

export function useLibrarySelection(): LibrarySelection {
  const [selectionMode, setSelectionMode] = useState(false);
  const [state, setState] = useState<SelectionState>(EMPTY);

  const enterSelectionMode = useCallback(() => setSelectionMode(true), []);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setState(EMPTY);
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setState((prev) => {
      const next = new Set(prev.ids);
      if (next.has(id)) {
        next.delete(id);
        return { ids: next, capBlocked: false };
      }
      if (next.size >= SELECTION_HARD_CAP) {
        return prev.capBlocked ? prev : { ids: prev.ids, capBlocked: true };
      }
      next.add(id);
      return { ids: next, capBlocked: false };
    });
  }, []);

  const selectAllVisible = useCallback((ids: string[]) => {
    setState((prev) => {
      const next = new Set(prev.ids);
      let truncated = false;
      for (const id of ids) {
        if (next.has(id)) continue;
        if (next.size >= SELECTION_HARD_CAP) {
          truncated = true;
          break;
        }
        next.add(id);
      }
      return { ids: next, capBlocked: truncated };
    });
  }, []);

  const deselectAllVisible = useCallback((ids: string[]) => {
    setState((prev) => {
      const next = new Set(prev.ids);
      for (const id of ids) next.delete(id);
      return { ids: next, capBlocked: false };
    });
  }, []);

  const isAllVisibleSelected = useCallback(
    (ids: string[]) => ids.length > 0 && ids.every((id) => state.ids.has(id)),
    [state.ids],
  );

  const removeIds = useCallback((ids: string[]) => {
    setState((prev) => {
      const next = new Set(prev.ids);
      for (const id of ids) next.delete(id);
      return { ids: next, capBlocked: false };
    });
  }, []);

  return useMemo(
    () => ({
      selectionMode,
      selectedIds: state.ids,
      capBlocked: state.capBlocked,
      enterSelectionMode,
      exitSelectionMode,
      toggleSelected,
      selectAllVisible,
      deselectAllVisible,
      isAllVisibleSelected,
      removeIds,
    }),
    [
      selectionMode,
      state,
      enterSelectionMode,
      exitSelectionMode,
      toggleSelected,
      selectAllVisible,
      deselectAllVisible,
      isAllVisibleSelected,
      removeIds,
    ],
  );
}
