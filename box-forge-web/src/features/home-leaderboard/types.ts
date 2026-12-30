export type LeaderboardPeriod = "day" | "week" | "month";

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  name: string;
  avatar_url: string | null;
  count: number;
  is_me: boolean;
}

export interface LeaderboardMe {
  rank: number | null;
  count: number;
}

export interface Leaderboard {
  period: LeaderboardPeriod;
  window_start: string;
  entries: LeaderboardEntry[];
  me: LeaderboardMe;
}
