import type { LeaderboardPeriod } from "./types";

/** 空态/nudge 文案用的时间名词，跟随当前周期。 */
export const PERIOD_NOUN: Record<LeaderboardPeriod, string> = {
  day: "今天",
  week: "这周",
  month: "这个月",
};
