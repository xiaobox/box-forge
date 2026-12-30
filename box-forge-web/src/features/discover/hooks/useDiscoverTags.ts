import { useQuery } from "@tanstack/react-query";
import { fetchDiscoverTags } from "../api";
import { DISCOVER_TAGS_QUERY_KEY } from "../queryKeys";

export function useDiscoverTags() {
  return useQuery({
    queryKey: DISCOVER_TAGS_QUERY_KEY,
    queryFn: fetchDiscoverTags,
    staleTime: 5 * 60 * 1000,
  });
}
