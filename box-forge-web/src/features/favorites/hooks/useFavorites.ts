import { useQuery } from "@tanstack/react-query";
import { fetchFavoriteRefs } from "../api";
import { FAVORITES_IDS_QUERY_KEY } from "../queryKeys";

const EMPTY = new Map<string, string>();

/** asset_id → collection_id 映射。星标 fill = has；弹层夹 = get。 */
export function useFavorites(): Map<string, string> {
  const { data } = useQuery({
    queryKey: FAVORITES_IDS_QUERY_KEY,
    queryFn: async () =>
      new Map((await fetchFavoriteRefs()).map((r) => [r.asset_id, r.collection_id])),
    staleTime: 5 * 60 * 1000,
  });
  return data ?? EMPTY;
}
