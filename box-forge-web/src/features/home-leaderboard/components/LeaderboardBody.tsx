import { ForgeShimmer } from "../../../shared/loading";
import { LeaderboardChampion } from "./LeaderboardChampion";
import { LeaderboardChampionBanner } from "./LeaderboardChampionBanner";
import { LeaderboardEmpty } from "./LeaderboardEmpty";
import { LeaderboardMeRow } from "./LeaderboardMeRow";
import { LeaderboardOpenTail } from "./LeaderboardOpenTail";
import { LeaderboardRow } from "./LeaderboardRow";
import { LeaderboardRunnerUp } from "./LeaderboardRunnerUp";
import type { Leaderboard, LeaderboardPeriod } from "../types";

interface Props {
  data: Leaderboard | undefined;
  isLoading: boolean;
  isError: boolean;
  period: LeaderboardPeriod;
}

const FULL_BOARD = 10;

export function LeaderboardBody({ data, isLoading, isError, period }: Props) {
  if (isLoading) {
    return (
      <div className="lb-skeleton">
        <ForgeShimmer data-testid="lb-shimmer" className="lb-skeleton__champion" />
        <div className="lb-skeleton__runners">
          <ForgeShimmer data-testid="lb-shimmer" className="lb-skeleton__runner" />
          <ForgeShimmer data-testid="lb-shimmer" className="lb-skeleton__runner" />
        </div>
        {[0, 1, 2, 3].map((i) => (
          <ForgeShimmer key={i} data-testid="lb-shimmer" className="lb-skeleton__row" />
        ))}
      </div>
    );
  }

  if (isError || !data || data.entries.length === 0) {
    return <LeaderboardEmpty period={period} />;
  }

  const { entries } = data;
  const total = entries.length;
  const champion = entries[0];
  const max = champion.count || 1;
  const second = entries[1];
  const lead = second ? Math.max(0, champion.count - second.count) : null;
  // 用真实战况替代与面板副标题重复的「当前炉火最旺」
  const championSubtitle = lead != null ? `领先 ${lead} 件` : "独占榜首";
  const meInTop10 = entries.some((e) => e.is_me);
  const showTail = total < FULL_BOARD;

  // ≤2 人：榜首横幅取代三栏领奖台，避免一片空席占位把唯一真人淹没
  if (total < 3) {
    const rest = entries.slice(1);
    return (
      <div className="lb-list">
        <LeaderboardChampionBanner entry={champion} subtitle={championSubtitle} />
        {rest.length > 0 && (
          <div className="lb-rows">
            {rest.map((entry) => (
              <LeaderboardRow key={entry.user_id} entry={entry} ratio={entry.count / max} />
            ))}
          </div>
        )}
        {showTail && <LeaderboardOpenTail />}
        <LeaderboardMeRow me={data.me} inTop10={meInTop10} period={period} />
      </div>
    );
  }

  // ≥3 人：三栏领奖台 + 真人列表（不再补空席到 10）
  const rows = entries.slice(3);
  return (
    <div className="lb-list">
      <div className="lb-podium">
        <LeaderboardRunnerUp entry={entries[1]} ratio={entries[1].count / max} side="left" />
        <LeaderboardChampion entry={champion} ratio={1} subtitle={championSubtitle} />
        <LeaderboardRunnerUp entry={entries[2]} ratio={entries[2].count / max} side="right" />
      </div>
      {rows.length > 0 && (
        <div className="lb-rows">
          {rows.map((entry) => (
            <LeaderboardRow key={entry.user_id} entry={entry} ratio={entry.count / max} />
          ))}
        </div>
      )}
      {showTail && <LeaderboardOpenTail />}
      <LeaderboardMeRow me={data.me} inTop10={meInTop10} period={period} />
    </div>
  );
}
