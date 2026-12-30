import { Crown, Flame } from "lucide-react";
import { LeaderboardAvatar } from "./LeaderboardAvatar";
import { RankMedallion } from "./RankMedallion";
import type { LeaderboardEntry } from "../types";

interface Props {
  entry: LeaderboardEntry;
  /** 副标题：有亚军时「领先 X 件」，独占时「独占榜首」。 */
  subtitle?: string;
}

/** 稀疏榜（≤2 人）的榜首呈现：横向大横幅，视觉重量足够撑住首屏，
 *  取代「冠军 + 一堆空席占位」那种把唯一真人淹没的布局。 */
export function LeaderboardChampionBanner({ entry, subtitle }: Props) {
  return (
    <div className={`lb-banner${entry.is_me ? " is-me" : ""}`}>
      <div className="lb-banner__avatar">
        <span className="lb-diadem lb-diadem--banner" aria-hidden>
          <Crown size={22} strokeWidth={1.6} />
        </span>
        <LeaderboardAvatar name={entry.name} avatarUrl={entry.avatar_url} size="xl" />
      </div>
      <div className="lb-banner__body">
        <span className="lb-banner__name">{entry.name}</span>
        <span className="lb-nameplate__meta">
          <Flame size={12} strokeWidth={2.2} />
          {subtitle ?? "当前炉火最旺"}
        </span>
        <div className="lb-banner__meter">
          <div className="lb-bar lb-bar--champion" aria-hidden>
            <div className="lb-bar__fill" style={{ width: "100%" }} />
          </div>
          <span className="lb-champion__count tabular-nums">
            {entry.count}
            <span className="lb-champion__unit">件</span>
          </span>
        </div>
      </div>
      <span className="lb-banner__medal" aria-hidden>
        <RankMedallion rank={entry.rank} />
      </span>
    </div>
  );
}
