import { useQuery } from "@tanstack/react-query";
import { fetchCollections } from "../api";
import { COLLECTIONS_QUERY_KEY } from "../queryKeys";

export function useCollections() {
  return useQuery({
    queryKey: COLLECTIONS_QUERY_KEY,
    queryFn: fetchCollections,
    staleTime: 60 * 1000,
  });
}
