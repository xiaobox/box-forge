import { Link } from "react-router-dom";
import { BoxMascot } from "../../../shared/loading";

/** 收藏页空状态：全空 vs 当前 kind 筛选下为空。 */
export function EmptyFavorites({ hasFilter }: { hasFilter: boolean }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 px-6 py-20 text-center backdrop-blur-md">
      <BoxMascot size={56} className="mx-auto" />
      <p className="mt-5 font-display text-2xl font-bold tracking-tight text-fg">
        {hasFilter ? "这个分类还没有收藏" : "还没有收藏任何作品"}
      </p>
      {!hasFilter && (
        <p className="mt-2 text-sm text-fg-muted">
          去
          <Link
            to="/discover"
            className="mx-1 text-ember-text underline-offset-2 hover:underline"
          >
            发现页
          </Link>
          逛逛，点 ★ 收藏喜欢的作品
        </p>
      )}
    </div>
  );
}
