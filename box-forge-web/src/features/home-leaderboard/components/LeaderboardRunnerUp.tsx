import { LeaderboardAvatar } from "./LeaderboardAvatar";
import { RankMedallion } from "./RankMedallion";
import type { LeaderboardEntry } from "../types";

interface Props {
  entry: LeaderboardEntry;
  ratio?: number;
  side?: "left" | "right";
}

export function LeaderboardRunnerUp({ entry, ratio = 0, side = "left" }: Props) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className={`lb-runner lb-runner--${side}${entry.is_me ? " is-me" : ""}`}>
      <div className="lb-runner__rank">
        <RankMedallion rank={entry.rank} />
      </div>
      <div className="lb-runner__person">
        <LeaderboardAvatar name={entry.name} avatarUrl={entry.avatar_url} size="lg" />
        <span className="lb-runner__name" title={entry.name}>
          {entry.name}
        </span>
      </div>
      <div className="lb-bar lb-bar--runner" aria-hidden>
        <div className="lb-bar__fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="lb-runner__count tabular-nums">{entry.count}</span>
    </div>
  );
}
