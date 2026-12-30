import type { Leaderboard, LeaderboardPeriod } from "./types";

const MOCK_COUNTS = [42, 31, 27, 19, 14, 11, 8, 6, 4, 3];

/** dev-only mock 榜单：N 决定在榜人数，覆盖每一档呈现。
 *  N=0 空榜 / 1 独占横幅 / 2 横幅+亚军 / 3 领奖台 / 4-9 领奖台+列表 / 10 满榜。
 *  末位标记为「你」(is_me)。 */
export function mockLeaderboard(period: LeaderboardPeriod, n: number): Leaderboard {
  const size = Math.max(0, Math.min(10, n));
  const entries = Array.from({ length: size }, (_, i) => ({
    rank: i + 1,
    user_id: `mock-${i + 1}`,
    name: "创作者 " + (i + 1),
    avatar_url: null,
    count: MOCK_COUNTS[i],
    is_me: i === size - 1,
  }));
  const last = entries[entries.length - 1];
  return {
    period,
    window_start: "2026-06-01T00:00:00+08:00",
    entries,
    me: last ? { rank: last.rank, count: last.count } : { rank: null, count: 0 },
  };
}

/** 读 ?lbmock=N（仅 dev）。无参数返回 null（走真实接口）；?lbmock 不带值默认 10（满榜）。 */
export function readLeaderboardMockCount(): number | null {
  if (!import.meta.env.DEV) return null;
  const raw = new URLSearchParams(window.location.search).get("lbmock");
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : 10;
}
