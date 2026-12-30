import { useEffect, useRef, useState } from "react";

/**
 * 多图 picker 的「已点火」庆祝：每张新到的图触发一次 ember 闪烁（800ms）。
 * mount 时已经存在的 id 直接 seen，不闪 —— 避免 reload 时一齐闪。
 *
 * 入参：当前 picker 持有的（含空槽位）id 列表；空位用 null 占。
 * 返回：当前正处于闪烁动画中的 id 集合，调用方拼到 className。
 */
export function useFlashOnNew(selectedAssetIds: (string | null)[]): Set<string> {
  // initial seen = mount 时已经填进来的图 —— 它们不算「新到」，不闪。
  const initialSeen = useRef<Set<string>>(
    new Set(selectedAssetIds.filter((x): x is string => Boolean(x))),
  );
  const seenRef = initialSeen;
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fresh: string[] = [];
    for (const id of selectedAssetIds) {
      if (id && !seenRef.current.has(id)) {
        fresh.push(id);
        seenRef.current.add(id);
      }
    }
    if (fresh.length === 0) return;
    setFlashIds((prev) => {
      const next = new Set(prev);
      for (const id of fresh) next.add(id);
      return next;
    });
    const timeouts = fresh.map((id) =>
      setTimeout(() => {
        setFlashIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 800),
    );
    return () => {
      for (const t of timeouts) clearTimeout(t);
    };
  }, [selectedAssetIds]);

  return flashIds;
}
