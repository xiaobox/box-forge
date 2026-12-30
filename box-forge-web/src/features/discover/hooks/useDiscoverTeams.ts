import { useQuery } from "@tanstack/react-query";
import { fetchDiscoverTeams } from "../api";
import { DISCOVER_TEAMS_QUERY_KEY } from "../queryKeys";

export function useDiscoverTeams() {
  return useQuery({
    queryKey: DISCOVER_TEAMS_QUERY_KEY,
    queryFn: fetchDiscoverTeams,
    staleTime: 30 * 60 * 1000,
  });
}
