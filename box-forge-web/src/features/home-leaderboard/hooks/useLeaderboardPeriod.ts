import { useEffect, useState } from "react";
import type { LeaderboardPeriod } from "../types";

export const LEADERBOARD_PERIOD_STORAGE_KEY = "box-forge-leaderboard-period";

const VALID: readonly LeaderboardPeriod[] = ["day", "week", "month"];

function readPeriod(): LeaderboardPeriod {
  if (typeof window === "undefined") return "week";
  const stored = window.localStorage.getItem(LEADERBOARD_PERIOD_STORAGE_KEY);
  return VALID.includes(stored as LeaderboardPeriod) ? (stored as LeaderboardPeriod) : "week";
}

export function useLeaderboardPeriod() {
  const [period, setPeriodState] = useState<LeaderboardPeriod>(readPeriod);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(LEADERBOARD_PERIOD_STORAGE_KEY, period);
  }, [period]);

  return { period, setPeriod: (next: LeaderboardPeriod) => setPeriodState(next) };
}
