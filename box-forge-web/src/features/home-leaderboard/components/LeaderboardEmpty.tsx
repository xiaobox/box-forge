import { Link } from "react-router-dom";
import { PERIOD_NOUN } from "../periodLabels";
import type { LeaderboardPeriod } from "../types";

export function LeaderboardEmpty({ period }: { period: LeaderboardPeriod }) {
  return (
    <div className="lb-empty">
      <p className="lb-empty__line">{PERIOD_NOUN[period]}还没人开炉</p>
      <Link to="/t2i" className="lb-empty__cta">
        来锻造第一件 →
      </Link>
    </div>
  );
}
