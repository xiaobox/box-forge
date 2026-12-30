import { Hammer } from "lucide-react";
import { Link } from "react-router-dom";

/** 列表未满 10 席时的收尾：一条召唤式虚位提示，取代逐行空席占位。
 *  不写「还差 N 席」，避免强调冷清；只发出「下一个就是你」的邀请。 */
export function LeaderboardOpenTail() {
  return (
    <Link to="/t2i" className="lb-tail">
      <span className="lb-tail__rule" aria-hidden />
      <span className="lb-tail__text">
        <Hammer size={13} strokeWidth={1.9} />
        虚位以待 · 下一个就是你
      </span>
      <span className="lb-tail__rule" aria-hidden />
    </Link>
  );
}
