import { Crown, Flame } from "lucide-react";
import { LeaderboardAvatar } from "./LeaderboardAvatar";
import { RankMedallion } from "./RankMedallion";
import type { LeaderboardEntry } from "../types";

interface Props {
  entry: LeaderboardEntry;
  /** 件数 / 冠军件数（榜首恒为 1，满格）。 */
  ratio?: number;
  /** 副标题：有亚军时「领先 X 件」，独占时「独占榜首」。 */
  subtitle?: string;
}

export function LeaderboardChampion({ entry, ratio = 1, subtitle }: Props) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className={`lb-champion${entry.is_me ? " is-me" : ""}`}>
      <span className="lb-champion__rank" aria-hidden>
        <RankMedallion rank={entry.rank} />
      </span>
      <div className="lb-champion__avatar">
        <span className="lb-diadem" aria-hidden>
          <Crown size={26} strokeWidth={1.6} />
        </span>
        <LeaderboardAvatar name={entry.name} avatarUrl={entry.avatar_url} size="xl" />
      </div>
      <div className="lb-nameplate">
        <span className="lb-nameplate__name" title={entry.name}>
          {entry.name}
        </span>
        <span className="lb-nameplate__meta">
          <Flame size={12} strokeWidth={2.2} />
          {subtitle ?? "当前炉火最旺"}
        </span>
      </div>
      <div className="lb-champion__meter">
        <div className="lb-bar lb-bar--champion" aria-hidden>
          <div className="lb-bar__fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="lb-champion__count tabular-nums">
          {entry.count}
          <span className="lb-champion__unit">件</span>
        </span>
      </div>
    </div>
  );
}
