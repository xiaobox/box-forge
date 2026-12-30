import type { LeaderboardPeriod } from "./types";

export const LEADERBOARD_QUERY_KEY = (period: LeaderboardPeriod) =>
  ["discover", "leaderboard", period] as const;
