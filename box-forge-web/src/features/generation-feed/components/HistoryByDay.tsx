import { useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { AssetCard } from "../../library/components/AssetCard";
import type { Generation } from "../../../lib/types";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { useCollapsedDays } from "../hooks/useCollapsedDays";
import { groupByDay, type DayGroup } from "../lib/dayGroups";
import { kindThumbLabel } from "../lib/kindLabels";
import { FeedFailedTile } from "./FeedFailedTile";

const FIRST_SCREEN_EAGER = 8;
const RISE_STEP_MS = 60;
const RISE_MAX_STEPS = 8;
const TEASER_COUNT = 5;

interface Props {
  /** 已排除炉位占位与 hold 中的行，且已过可见性过滤。 */
  rows: readonly Generation[];
  retryPath: string;
  /** 折叠记忆的 localStorage 键，各生成页一把。 */
  storageKey: string;
  landedIds: ReadonlySet<string>;
  celebratingId: string | null;
  /** `?g=` 命中的行所属的天：本次会话展开（不写记忆），之后用户仍可折叠。 */
  focusDayKey?: string | null;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  /** 测试注入；默认当前时间。 */
  now?: Date;
}

/**
 * 出炉记录（spec 2026-08-27-hearth-and-history §3）：左侧时间轨 + 每天一节（标题可折叠 /
 * 折叠 teaser / 展开网格），卡片是功能完整的 AssetCard（图片方形、其余 16:9，每行至多 4 张），
 * 失败行同尺寸。
 */
export function HistoryByDay({
  rows,
  retryPath,
  storageKey,
  landedIds,
  celebratingId,
  focusDayKey,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  now,
}: Props) {
  const groups = useMemo(() => groupByDay(rows, now ?? new Date()), [rows, now]);
  const { isExpanded, toggle, expand } = useCollapsedDays(storageKey);
  const sentinelRef = useRef<HTMLDivElement>(null);
  useInfiniteScroll(sentinelRef, fetchNextPage, hasNextPage && !isFetchingNextPage, undefined, "600px");

  // `?g=` 命中一个默认折叠的天时只展开一次（本次会话，不写记忆），之后用户仍可再折叠——不能靠
  // `isExpanded(...) || g.key === focusDayKey` 硬钉住（那样用户永远关不掉这天）。
  // render-phase 调整（受 prevFocus 守卫，只在 focusDayKey 真变化时触发一次）：
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  const [prevFocus, setPrevFocus] = useState<string | null>(null);
  if ((focusDayKey ?? null) !== prevFocus) {
    setPrevFocus(focusDayKey ?? null);
    if (focusDayKey) expand(focusDayKey);
  }

  return (
    <section aria-label="出炉记录" className="relative pl-5">
      <div aria-hidden className="absolute bottom-0 left-[3px] top-3 w-px bg-gradient-to-b from-ember-500/60 via-border to-transparent" />
      {groups.map((g, index) => (
        <DaySection
          key={g.key}
          group={g}
          expanded={isExpanded(g.key, index)}
          onToggle={() => toggle(g.key, index)}
          retryPath={retryPath}
          landedIds={landedIds}
          celebratingId={celebratingId}
        />
      ))}
      <div ref={sentinelRef} aria-hidden className="h-1" />
      {isFetchingNextPage && <p className="mt-4 text-center text-xs text-fg-subtle">继续翻炉…</p>}
    </section>
  );
}

function DaySection({
  group,
  expanded,
  onToggle,
  retryPath,
  landedIds,
  celebratingId,
}: {
  group: DayGroup<Generation>;
  expanded: boolean;
  onToggle: () => void;
  retryPath: string;
  landedIds: ReadonlySet<string>;
  celebratingId: string | null;
}) {
  const count = `${group.rows.length} 炉`;
  const failed = group.failedCount > 0 ? ` · ${group.failedCount} 炉没成` : "";
  return (
    <div className="relative mb-6">
      <span
        aria-hidden
        className={
          "absolute -left-5 top-2 h-[7px] w-[7px] rounded-full ring-4 ring-bg " +
          (group.isRecent ? "bg-ember-500" : "bg-fg-subtle/40")
        }
      />
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex w-full items-center gap-3 rounded-md py-1 text-left transition-colors duration-instant hover:bg-surface-2/60"
      >
        <span className="font-display text-base font-bold tracking-tight text-fg">{group.label}</span>
        <span className="text-2xs text-fg-subtle">
          {count}
          {failed}
        </span>
        <span className="ml-auto inline-flex items-center gap-1 text-2xs text-fg-subtle">
          {expanded ? "收起" : "展开"}
          {expanded ? <ChevronUp size={12} strokeWidth={1.75} /> : <ChevronDown size={12} strokeWidth={1.75} />}
        </span>
      </button>
      {expanded ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {group.rows.map((g, i) => (
            <HistoryTile
              key={g.id}
              generation={g}
              index={i}
              retryPath={retryPath}
              landed={landedIds.has(g.id)}
              celebrating={celebratingId === g.id}
            />
          ))}
        </div>
      ) : (
        <DayTeaser group={group} onExpand={onToggle} />
      )}
    </div>
  );
}

function DayTeaser({ group, onExpand }: { group: DayGroup<Generation>; onExpand: () => void }) {
  const shown = group.rows.slice(0, TEASER_COUNT);
  const rest = group.rows.length - shown.length;
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label={`展开${group.label}的 ${group.rows.length} 炉`}
      className="mt-2 flex items-center gap-1.5 rounded-md py-1 transition-opacity duration-instant hover:opacity-90"
    >
      {shown.map((g) => (
        <TeaserThumb key={g.id} generation={g} label={group.label} />
      ))}
      {rest > 0 && <span className="ml-1 text-2xs text-fg-subtle">+{rest}</span>}
    </button>
  );
}

function TeaserThumb({ generation, label }: { generation: Generation; label: string }) {
  const [failed, setFailed] = useState(false);
  const cover = generation.output_assets?.[0];
  const src = cover?.thumbnail_url ?? cover?.card_preview_url ?? null;
  const alt = `${label}的作品`;
  if (!failed && src && generation.status !== "failed") {
    return (
      <img
        src={src}
        alt={alt}
        className="h-9 w-16 rounded-md object-cover opacity-80 ring-1 ring-inset ring-fg/[0.06]"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={alt}
      className={
        "flex h-9 w-16 items-center justify-center rounded-md text-2xs " +
        (generation.status === "failed" ? "bg-error/10 text-error" : "bg-surface-2 text-fg-subtle")
      }
    >
      {generation.status === "failed" ? "没成" : kindThumbLabel(generation.kind)}
    </span>
  );
}

function HistoryTile({
  generation,
  index,
  retryPath,
  landed,
  celebrating,
}: {
  generation: Generation;
  index: number;
  retryPath: string;
  landed: boolean;
  celebrating: boolean;
}) {
  if (generation.status === "failed") {
    // 网格最窄到 4 列（每格约 205px），失败卡走紧凑档才不会撑破 16:9。
    return <FeedFailedTile generation={generation} retryPath={retryPath} density="compact" />;
  }
  const coverId = generation.output_asset_ids[0];
  if (!coverId) return null;
  const coverPreview = generation.output_assets?.find((a) => a.asset_id === coverId);
  return (
    <div
      data-feed-id={generation.id}
      className={"relative " + (landed ? "forge-land" : "forge-rise")}
      style={{ "--rise-delay": `${Math.min(index, RISE_MAX_STEPS - 1) * RISE_STEP_MS}ms` } as React.CSSProperties}
    >
      <AssetCard
        assetId={coverId}
        generationId={generation.id}
        modelId={generation.model_id}
        prompt={generation.prompt}
        createdAt={generation.created_at}
        kind={generation.kind}
        params={generation.params}
        assetPreview={coverPreview}
        siblingAssetIds={generation.output_asset_ids}
        stackCount={generation.output_asset_ids.length}
        eagerFirstScreen={index < FIRST_SCREEN_EAGER}
        aspect={generation.kind === "text_to_image" ? "square" : "video"}
      />
      {landed && (
        <span className="pointer-events-none absolute left-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-ember-500/40 bg-bg/70 px-2 py-0.5 text-2xs font-semibold text-ember-text backdrop-blur-md">
          <Sparkles size={10} strokeWidth={1.75} />
          刚出炉
        </span>
      )}
      {celebrating && <div aria-hidden className="forge-celebrate pointer-events-none absolute inset-0 rounded-xl" />}
    </div>
  );
}
