import { apiJson } from "../../lib/api";
import { mockLeaderboard, readLeaderboardMockCount } from "./devMock";
import type { Leaderboard, LeaderboardPeriod } from "./types";

export function fetchLeaderboard(period: LeaderboardPeriod): Promise<Leaderboard> {
  const mockN = readLeaderboardMockCount();
  if (mockN !== null) {
    return Promise.resolve(mockLeaderboard(period, mockN));
  }
  return apiJson<Leaderboard>(`/api/v1/discover/leaderboard?period=${period}`);
}
