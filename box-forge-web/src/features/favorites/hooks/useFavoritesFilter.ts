import { useSearchParams } from "react-router-dom";
import type { DiscoverKind } from "../../discover/hooks/useDiscoverFilters";

/**
 * 收藏页筛选 —— URL 是真源：
 * - `?kind=` 大类(复用 discover 的 KindSegmented/DiscoverKind)
 * - `?c=` 当前收藏夹 id(缺省=全部收藏)
 */
export function useFavoritesFilter() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("kind");
  const kind: DiscoverKind =
    raw === "image" || raw === "video" || raw === "digital_human" ? raw : "all";
  const collectionId = params.get("c") ?? undefined;

  const setKind = (next: DiscoverKind) => {
    const p = new URLSearchParams(params);
    if (next === "all") p.delete("kind");
    else p.set("kind", next);
    setParams(p, { replace: true });
  };
  const setCollectionId = (next: string | undefined) => {
    const p = new URLSearchParams(params);
    if (next === undefined) p.delete("c");
    else p.set("c", next);
    setParams(p, { replace: true });
  };

  return { kind, setKind, collectionId, setCollectionId };
}
