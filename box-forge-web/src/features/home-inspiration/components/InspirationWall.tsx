import { useEffect, useMemo, useRef, useState } from "react";
import { Play } from "lucide-react";
import { DiscoverLightbox } from "../../discover/components/DiscoverLightbox";
import { ForgeShimmer } from "../../../shared/loading";
import { useColumnCount } from "../../discover/hooks/useColumnCount";
import {
  assignDiscoverColumns,
  getDiscoverCardAspectRatio,
  getDiscoverSkeletonAspectRatio,
} from "../../discover/galleryLayout";
import type { DiscoverItem } from "../../discover/types";
import { useInspirationFeed } from "../hooks/useInspirationFeed";

// 一屏窗口最多铺 24 格;池子(≤48)里多出来的作品是各格轮换的备用批。
const DISPLAY_MAX = 24;
// 每 6 秒整墙逐格错峰换一批。
const ROTATE_INTERVAL_MS = 6000;
/** 轮换备图预热延迟:让位给英雄墙与首屏 card,备图在首轮轮换前 2.5s 备好即可。 */
export const PRELOAD_DELAY_MS = 3500;

// 灵感墙是第二屏「工坊动态」的内容面板(标题已收编进区头,中央暗场退役)。
// 唯一保留的暗场:底部收口 —— 沉回主题面色,固定高度的裁切边融进页面实底。
const WELD_BOTTOM =
  "linear-gradient(0deg, " +
  "color-mix(in oklab, var(--bg) 90%, transparent) 0%, " +
  "color-mix(in oklab, var(--bg) 42%, transparent) 9%, " +
  "transparent 22%)";

// 与 hero 氛围墙的材质差异化:这里 gap 大一档(hero 墙 8px 无缝),
// 卡片可点、hover 出 prompt 信息。
const COL_WRAP = "flex min-w-0 flex-1 flex-col gap-3 sm:gap-4 xl:gap-5";
const ROW_WRAP = "flex items-start gap-3 sm:gap-4 xl:gap-5";

/** 某个槽位(idx)的轮换序列:从池子里按 displayCount 步长取 idx, idx+dc, idx+2dc…。
 *  布局固定 displayCount 个槽,每槽轮流显示自己序列里的作品(本地翻,不重新 fetch)。 */
export function buildTileSeries(
  pool: DiscoverItem[],
  idx: number,
  displayCount: number,
): DiscoverItem[] {
  const series: DiscoverItem[] = [];
  for (let i = idx; i < pool.length; i += displayCount) series.push(pool[i]);
  return series;
}

/** 只展示能出静帧的作品:图片总能渲(card/thumb/原图),视频必须有首帧(card 或 thumb)。 */
function canShowStill(it: DiscoverItem): boolean {
  return it.kind === "image" || Boolean(it.card_preview_url || it.thumbnail_url);
}

function stillSrc(it: DiscoverItem): string {
  // 优先 900 WebP card preview(更清晰),退 thumb,再退原图。
  return it.card_preview_url ?? it.thumbnail_url ?? it.display_url;
}

/** 一个固定比例的槽位:在自己的轮换序列里翻页,旧图淡出 + 新图错峰淡入(crossfade)。
 *  槽位 key 用 idx(不用 asset_id),保证轮换时组件不重挂、墙不重排。
 *  (导出仅供测试,同 buildTileSeries。) */
export function RotatingTile({
  series,
  round,
  aspectRatio,
  staggerMs,
  onOpen,
}: {
  series: DiscoverItem[];
  round: number;
  aspectRatio: string;
  staggerMs: number;
  onOpen: (item: DiscoverItem) => void;
}) {
  const item = series[round % series.length];
  const prevRef = useRef(item);
  const prev = prevRef.current;
  useEffect(() => {
    prevRef.current = item;
  }, [item]);

  const changed = prev.asset_id !== item.asset_id;

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      style={{ aspectRatio }}
      className="media-frame group relative block w-full overflow-hidden rounded-md bg-surface-2 shadow-elev-1 ring-1 ring-fg/[0.07] transition-shadow duration-medium ease-move hover:shadow-glow-ember focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50"
      data-asset-id={item.asset_id}
      aria-label={`打开「${item.prompt.slice(0, 24)}」`}
    >
      {/* 底层:上一张,crossfade 期间被新图盖住(只在真正换图时渲)。
          key 让失败状态(onError 手设的 style.visibility,不在 React 管理内)随旧元素
          一起丢弃,否则一次失败永久隐藏该槽位底图;前缀 prev- 隔离顶层 key 命名空间,
          防 React 把隐藏过的旧底图节点跨槽位复用成新顶图。 */}
      {changed && (
        <img
          key={`prev-${prev.asset_id}`}
          src={stillSrc(prev)}
          alt=""
          aria-hidden
          decoding="async"
          onError={(e) => {
            const el = e.currentTarget;
            // video 失去缩略图没静帧可退(display_url 是 mp4,img 渲不了)→ 直接藏;
            // image 先退原图,原图也坏再藏。藏起露槽底色,不出 broken「?」。
            if (prev.kind !== "video" && el.src !== prev.display_url)
              el.src = prev.display_url;
            else el.style.visibility = "hidden";
          }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {/* 顶层:当前一张。key 随 asset 变 → 重挂触发淡入;错峰 delay 让整墙波浪翻涌。
          thumb 坏(预签名过期等)回退原图,避免出现 broken「?」占位。 */}
      <img
        key={item.asset_id}
        src={stillSrc(item)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={(e) => {
          const el = e.currentTarget;
          if (item.kind !== "video" && el.src !== item.display_url)
            el.src = item.display_url;
          else el.style.visibility = "hidden";
        }}
        style={{ animationDelay: `${staggerMs}ms` }}
        className="absolute inset-0 h-full w-full object-cover transition-transform duration-long ease-enter [animation:inspiration-tile-in_700ms_ease-out_both] group-hover:scale-[1.03]"
      />
      {item.kind === "video" && (
        <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-spark-500/30 bg-bg/45 px-2 py-0.5 text-2xs font-medium text-spark-300 shadow-elev-1 backdrop-blur-md">
          <Play size={9} fill="currentColor" strokeWidth={0} />
          视频
        </span>
      )}
      {/* hover 信息层:固定深色 scrim + 固定浅字(媒体 chrome 豁免,不跟主题切,
          同 DiscoverCard 范式)—— 内容卡片与 hero 氛围墙的差异之一。 */}
      <span className="media-card-hover-scrim pointer-events-none absolute inset-x-0 bottom-0 block px-2.5 pb-2.5 pt-12 text-left opacity-0 transition-opacity duration-medium ease-move group-hover:opacity-100">
        <span className="line-clamp-2 text-xs leading-relaxed text-white">
          {item.prompt}
        </span>
      </span>
    </button>
  );
}

export function InspirationWall() {
  const { items: rawPool, isLoading } = useInspirationFeed();
  const cols = useColumnCount();
  // 第二屏灵感墙占 ⅔ 宽:与锻造榜同排时(≥lg ⟺ 全局列数 ≥4)列数减一,
  // 单卡更大更精;< lg 上下堆叠回全宽,列数照旧。
  const wallCols = cols >= 4 ? cols - 1 : cols;
  const [openItem, setOpenItem] = useState<DiscoverItem | null>(null);
  const [round, setRound] = useState(0);

  const pool = useMemo(() => rawPool.filter(canShowStill), [rawPool]);
  const displayCount = Math.min(DISPLAY_MAX, pool.length);
  const canRotate = pool.length > displayCount;

  // 预热轮换备图:换批时直接命中浏览器缓存,不出现加载占位。
  // ① 不轮换(池子 ≤ 一屏)就不预热——可见 tile 自己 render 即加载。
  // ② 只预热首批之外的备图(首批 tile 自己 render 即加载,lazy 的等滚到再说),
  //    并延后到 PRELOAD_DELAY_MS——首页一进来是英雄墙 + 首屏在抢带宽,备图 6s 后才用,
  //    3.5s 起跑仍留 2.5s 余量(2026-09-03 用户反馈首页首开慢:88 张同时拉)。
  useEffect(() => {
    if (!canRotate) return;
    const id = window.setTimeout(() => {
      pool.slice(displayCount).forEach((it) => {
        const img = new Image();
        img.src = stillSrc(it);
      });
    }, PRELOAD_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [pool, canRotate, displayCount]);

  // 池子比一屏大才轮换;每 6s round++,各槽据此翻到序列下一张。
  // 尊重 prefers-reduced-motion:这类用户不要自动轮换,只看首批静态墙。
  useEffect(() => {
    if (!canRotate) return;
    const reduceMq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    if (reduceMq?.matches) return;
    const id = window.setInterval(
      () => setRound((r) => r + 1),
      ROTATE_INTERVAL_MS,
    );
    return () => window.clearInterval(id);
  }, [canRotate]);

  // 无作品 / feed 出错 → 不渲染,首页不留空窗口
  if (!isLoading && pool.length === 0) return null;

  // 布局算一次:用池子前 displayCount 张定列结构 + 各槽固定比例;轮换只换格内的图。
  const headItems = pool.slice(0, displayCount);
  const columns = assignDiscoverColumns(headItems, wallCols);

  return (
    <div className="relative isolate h-[var(--pulse-h,clamp(460px,70vh,760px))] min-w-0 overflow-hidden">
      {isLoading ? (
        <div className={ROW_WRAP}>
          {Array.from({ length: wallCols }).map((_, ci) => (
            <div key={ci} className={COL_WRAP}>
              {Array.from({ length: 4 }).map((_, ri) => (
                <ForgeShimmer
                  key={ri}
                  style={{
                    animationDelay: `${(ci + ri * wallCols) * 60}ms`,
                    aspectRatio: getDiscoverSkeletonAspectRatio(ci + ri * wallCols),
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className={ROW_WRAP}>
          {columns.map((bucket, ci) => (
            <div key={ci} className={COL_WRAP}>
              {bucket.map(({ item, idx }) => (
                <RotatingTile
                  key={idx}
                  series={buildTileSeries(pool, idx, displayCount)}
                  round={round}
                  aspectRatio={getDiscoverCardAspectRatio(item)}
                  staggerMs={(idx % 8) * 90}
                  onOpen={setOpenItem}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: WELD_BOTTOM }}
      />

      {openItem && (
        <DiscoverLightbox item={openItem} onClose={() => setOpenItem(null)} />
      )}
    </div>
  );
}
