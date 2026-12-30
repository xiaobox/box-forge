import { Link } from "react-router-dom";
import { PERIOD_NOUN } from "../periodLabels";
import type { LeaderboardMe, LeaderboardPeriod } from "../types";

interface Props {
  me: LeaderboardMe;
  inTop10: boolean;
  period: LeaderboardPeriod;
}

export function LeaderboardMeRow({ me, inTop10, period }: Props) {
  if (inTop10) return null; // 已在榜内高亮，不重复钉行

  if (me.count <= 0) {
    return (
      <div className="lb-me lb-me--nudge">
        <span className="lb-me__hint">{PERIOD_NOUN[period]}还没开炉</span>
        <Link to="/t2i" className="lb-me__cta">
          去锻造 →
        </Link>
      </div>
    );
  }

  return (
    <div className="lb-me">
      <span className="lb-me__label">你</span>
      <span className="lb-me__rank">第 {me.rank} 名</span>
      <span className="lb-me__count tabular-nums">{me.count}</span>
    </div>
  );
}
