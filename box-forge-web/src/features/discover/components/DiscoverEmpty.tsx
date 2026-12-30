import { Flame, FilterX } from "lucide-react";
import { Link } from "react-router-dom";
import { Button, buttonClassName } from "../../../shared/components/forge";

interface Props {
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  /** 当前生效的搜索关键词;非空时空态文案换成「没找到含「{query}」的作品」。 */
  query?: string;
}

export function DiscoverEmpty({ hasActiveFilters, onClearFilters, query }: Props) {
  if (hasActiveFilters) {
    return (
      <div className="mx-auto flex max-w-[480px] flex-col items-center gap-4 px-6 py-24 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-fg-muted">
          <FilterX size={26} strokeWidth={1.5} />
        </span>
        <h2 className="font-display text-2xl font-bold text-fg">
          {query ? "没找到相关作品" : "这个分类还没有作品"}
        </h2>
        <p className="text-sm leading-relaxed text-fg-muted">
          {query ? "换个说法试试，或去掉几个条件" : "换个筛选条件，或者清除筛选看全部作品。"}
        </p>
        {onClearFilters && (
          <Button variant="forge" onClick={onClearFilters} className="mt-2">
            清除筛选
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-[480px] flex-col items-center gap-4 px-6 py-24 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ember-500/10 text-ember-text">
        <Flame size={26} strokeWidth={1.5} />
      </span>
      <h2 className="font-display text-2xl font-bold text-fg">
        这座工坊还很安静
      </h2>
      <p className="text-sm leading-relaxed text-fg-muted">
        发现页会汇集所有同事的作品。等第一炉火点亮，这里就会热闹起来。
      </p>
      <Link
        to="/t2i"
        className={buttonClassName({ variant: "forge", className: "mt-2" })}
      >
        去图片生成
      </Link>
    </div>
  );
}
