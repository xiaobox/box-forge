import { useQuery } from "@tanstack/react-query";
import { fetchLeaderboard } from "../api";
import { LEADERBOARD_QUERY_KEY } from "../queryKeys";
import type { LeaderboardPeriod } from "../types";

export function useLeaderboard(period: LeaderboardPeriod) {
  return useQuery({
    queryKey: LEADERBOARD_QUERY_KEY(period),
    queryFn: () => fetchLeaderboard(period),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}
