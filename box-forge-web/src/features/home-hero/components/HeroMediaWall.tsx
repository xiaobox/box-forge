import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { getDiscoverCardAspectRatio } from "../../discover/galleryLayout";
import { useColumnCount } from "../../discover/hooks/useColumnCount";
import type { DiscoverItem } from "../../discover/types";
import { useHeroWallAssets } from "../hooks/useHeroWallAssets";
import {
  distributeWallColumns,
  wallColumnDrift,
  wallStillSrc,
} from "../wallLayout";

/** 单格:固定比例占位(列宽 × aspect-ratio),加载前后高度不变,loop 位移不漂。
 *  加载失败 card→thumb→静默卸载不留洞;轨道上下两份复制是同 URL,
 *  失败对称发生,列高对称收缩,-50% 的无缝 loop 不破。
 *  视频作品只用其静帧预览 —— 这里永远是 <img>,不挂 <video>。 */
/** 每列首屏可见的张数:86vh 的 hero 视口大约容得下 2–3 张,这几张先加载(高优先级),
 *  其余等首批落定(或兜底 2.5s)再补——首页一进来不再 40 张一起抢带宽。 */
export const WALL_EAGER_PER_COLUMN = 3;
const WALL_DEFERRED_FALLBACK_MS = 2500;

function WallTile({
  item,
  eager,
  ready,
  onEagerSettled,
}: {
  item: DiscoverItem;
  eager: boolean;
  ready: boolean;
  onEagerSettled?: () => void;
}) {
  const [src, setSrc] = useState(() => wallStillSrc(item));
  if (!src) return null;
  const shouldLoad = eager || ready;
  return (
    <figure
      className="home-hero__wall-item"
      style={{ aspectRatio: getDiscoverCardAspectRatio(item) }}
    >
      <img
        src={shouldLoad ? src : undefined}
        data-wall-src={src}
        alt=""
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "low"}
        decoding="async"
        draggable={false}
        onLoad={eager ? onEagerSettled : undefined}
        onError={() => {
          if (eager) onEagerSettled?.();
          setSrc((cur) =>
            item.thumbnail_url && cur !== item.thumbnail_url
              ? item.thumbnail_url
              : null,
          );
        }}
      />
    </figure>
  );
}

/** 动态熔炉媒体墙:全员真实作品多列缓慢垂直漂移(奇偶列反向、各列周期错开),
 *  纯 CSS transform 驱动,hover 炉前即暂停。纯装饰层:aria-hidden + 不收 pointer。
 *  每列内容复制一倍做无缝垂直 loop;作品不足(<WALL_MIN_ITEMS)或加载中
 *  退化为静态熔炉渐变底(--fallback),hero 永不空白。 */
export function HeroMediaWall() {
  const { items, isLoading } = useHeroWallAssets();
  const cols = useColumnCount();
  const columns = useMemo(
    () => distributeWallColumns(items, cols),
    [items, cols],
  );
  const live = !isLoading && columns.length > 0;
  // 首批(每列前 WALL_EAGER_PER_COLUMN 张)全部落定 → 放行其余 tile;兜底定时器防某张卡住。
  const eagerTotal = columns.reduce(
    (n, column) => n + Math.min(WALL_EAGER_PER_COLUMN, column.length),
    0,
  );
  const [settled, setSettled] = useState(0);
  const [deferredReady, setDeferredReady] = useState(false);
  const ready = deferredReady || (eagerTotal > 0 && settled >= eagerTotal);
  useEffect(() => {
    if (!live || ready) return;
    const id = window.setTimeout(() => setDeferredReady(true), WALL_DEFERRED_FALLBACK_MS);
    return () => window.clearTimeout(id);
  }, [live, ready]);
  const onEagerSettled = useCallback(() => setSettled((n) => n + 1), []);

  return (
    <div
      className={`home-hero__wall${live ? "" : " home-hero__wall--fallback"}`}
      aria-hidden="true"
    >
      {live &&
        columns.map((column, ci) => {
          const drift = wallColumnDrift(ci, cols);
          return (
            <div
              key={ci}
              className={`home-hero__wall-col${
                drift.direction === "down" ? " home-hero__wall-col--down" : ""
              }`}
              style={{ "--wall-col-idx": ci } as CSSProperties}
            >
              <div
                className="home-hero__wall-track"
                style={{ "--wall-dur": `${drift.durationS}s` } as CSSProperties}
              >
                {[...column, ...column].map((item, i) => (
                  <WallTile
                    key={i}
                    item={item}
                    eager={i < WALL_EAGER_PER_COLUMN}
                    ready={ready}
                    onEagerSettled={i < WALL_EAGER_PER_COLUMN ? onEagerSettled : undefined}
                  />
                ))}
              </div>
            </div>
          );
        })}
    </div>
  );
}
