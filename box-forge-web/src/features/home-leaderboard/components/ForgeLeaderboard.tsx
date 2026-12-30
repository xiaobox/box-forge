import { ArrowRight, Flame, Hammer, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { useLeaderboard } from "../hooks/useLeaderboard";
import { useLeaderboardPeriod } from "../hooks/useLeaderboardPeriod";
import { LeaderboardBody } from "./LeaderboardBody";
import { LeaderboardPeriodTabs } from "./LeaderboardPeriodTabs";

export function ForgeLeaderboard() {
  const { period, setPeriod } = useLeaderboardPeriod();
  const { data, isLoading, isError } = useLeaderboard(period);

  return (
    <aside className="lb-panel" aria-label="锻造排行榜">
      <div className="lb-panel__head">
        <div className="lb-panel__brand">
          <p className="lb-panel__eyebrow">
            <Flame size={12} strokeWidth={2.2} />
            FORGE BOARD
          </p>
          <div className="lb-panel__identity">
            <span className="lb-panel__mark" aria-hidden>
              <Trophy size={20} strokeWidth={1.85} />
            </span>
            <h2 className="lb-panel__title">锻造榜</h2>
          </div>
          <p className="lb-panel__subtitle">当前炉火最旺的创作者</p>
        </div>
        <LeaderboardPeriodTabs period={period} onChange={setPeriod} />
      </div>
      <LeaderboardBody data={data} isLoading={isLoading} isError={isError} period={period} />
      <div className="lb-panel__foot">
        <span>
          <Hammer size={14} strokeWidth={1.9} />
          每一次锻造，都是通往神作的一步。
        </span>
        <Link to="/t2i">
          去锻造
          <ArrowRight size={15} strokeWidth={1.9} />
        </Link>
      </div>
    </aside>
  );
}
