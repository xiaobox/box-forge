import { useEffect, useState } from "react";

/** 单件:每个 output 一卡(默认,现状)。成组:同一 generation 折叠成一张堆叠卡。 */
export type LibraryViewMode = "single" | "grouped";

export const LIBRARY_VIEW_MODE_STORAGE_KEY = "box-forge-library-view";

function readMode(): LibraryViewMode {
  if (typeof window === "undefined") return "single";
  const stored = window.localStorage.getItem(LIBRARY_VIEW_MODE_STORAGE_KEY);
  return stored === "grouped" || stored === "single" ? stored : "single";
}

export function useLibraryViewMode() {
  const [viewMode, setViewModeState] = useState<LibraryViewMode>(readMode);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, viewMode);
  }, [viewMode]);

  return {
    viewMode,
    setViewMode: (next: LibraryViewMode) => setViewModeState(next),
  };
}
