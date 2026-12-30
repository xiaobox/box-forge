import { useEffect, useState } from "react";

const QUERIES = [
  { mq: "(min-width: 1280px)", cols: 5 },
  { mq: "(min-width: 1024px)", cols: 4 },
  { mq: "(min-width: 640px)", cols: 3 },
] as const;

const DEFAULT_COLS = 2;

function readCols(): number {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return DEFAULT_COLS;
  }
  for (const { mq, cols } of QUERIES) {
    if (window.matchMedia(mq).matches) return cols;
  }
  return DEFAULT_COLS;
}

export function useColumnCount(): number {
  const [cols, setCols] = useState<number>(readCols);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mqls = QUERIES.map(({ mq, cols }) => ({
      mql: window.matchMedia(mq),
      cols,
    }));
    function update() {
      for (const { mql, cols } of mqls) {
        if (mql.matches) {
          setCols(cols);
          return;
        }
      }
      setCols(DEFAULT_COLS);
    }
    update();
    mqls.forEach(({ mql }) => mql.addEventListener("change", update));
    return () => mqls.forEach(({ mql }) => mql.removeEventListener("change", update));
  }, []);

  return cols;
}
