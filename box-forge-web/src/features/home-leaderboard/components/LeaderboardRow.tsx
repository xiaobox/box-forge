import { LeaderboardAvatar } from "./LeaderboardAvatar";
import { RankMedallion } from "./RankMedallion";
import type { LeaderboardEntry } from "../types";

interface Props {
  entry: LeaderboardEntry;
  /** 件数 / 冠军件数，决定热度条长度。 */
  ratio?: number;
}

export function LeaderboardRow({ entry, ratio = 0 }: Props) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className={`lb-row${entry.is_me ? " is-me" : ""}`}>
      <RankMedallion rank={entry.rank} />
      <LeaderboardAvatar name={entry.name} avatarUrl={entry.avatar_url} />
      <span className="lb-row__name" title={entry.name}>
        {entry.name}
      </span>
      <div className="lb-bar" aria-hidden>
        <div className="lb-bar__fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="lb-row__count tabular-nums">{entry.count}</span>
    </div>
  );
}
