import { useEffect, useState } from "react";
import { ArrowRight, Flame, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { statusLabel } from "../../../lib/statusLabels";
import type { Generation, GenerationKind } from "../../../lib/types";
import { ProviderIcon } from "../../../shared/components/forge";
import { formatElapsedSince } from "../../../shared/generations/inFlight";
import { generationKindLabel, generationProgressPath } from "../../../shared/generations/routes";
import { FeedInFlightTile } from "./FeedInFlightTile";

interface Props {
  /** 已解析成行的炉位；null = 空炉位。长度 = limit。 */
  slots: readonly (Generation | null)[];
  /** 在途数超出炉位数的部分（软上限竞态）。 */
  overflow: number;
  limit: number;
  /** 本页 kind：这些任务渲染完整在途 tile；其余 kind 渲染异类炉位。 */
  pageKinds: readonly GenerationKind[];
  onTerminal: (latest: Generation, opts: { witnessed: boolean }) => void;
  onEmptySlotClick?: () => void;
}

/**
 * 炉台（spec 2026-08-27-hearth-and-history §3）：三个炉位只放在途任务。本页 kind 的任务是完整在途
 * tile（进度 / 工序 / 秒数），别的页面开的任务是「异类炉位」（kind + 已用时 + 去看看），空位虚线可点。
 */
export function Hearth({ slots, overflow, limit, pageKinds, onTerminal, onEmptySlotClick }: Props) {
  const filled = slots.filter((s) => s !== null).length;
  const inFlight = filled + overflow;
  const busy = inFlight > 0;
  return (
    <section aria-label="炉台" className="mb-6">
      <div className="mb-2 flex items-end justify-between gap-4">
        <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">· 炉台</p>
        <p
          role="status"
          aria-label={`在途 ${inFlight} / ${limit}`}
          className={
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs " +
            (busy
              ? "border-ember-500/25 bg-ember-500/[0.08] text-ember-text"
              : "border-border/60 bg-surface-2/60 text-fg-muted")
          }
        >
          <Flame size={12} strokeWidth={1.75} className={busy ? "text-ember-text" : "text-fg-subtle"} />
          <span className="tabular">
            {inFlight} / {limit}
          </span>
          <span>炉在途</span>
          {overflow > 0 && (
            <span className="rounded-full bg-ember-500 px-1.5 text-[10px] font-semibold text-fg-on-ember">+{overflow}</span>
          )}
        </p>
      </div>
      {/* 三个炉位等高：16:9 是下限不是固定盒（1280px 视口炉位仅 225×127，在途 tile 的内容放不下），
          行高跟着最高的炉位长。带 aspect-ratio 的网格项默认 align-self: start、且只在块轴 stretch 时
          Chromium 会按比例反推宽度撑破列，所以每个炉位根节点显式双轴 stretch；在途 tile 的发光外壳
          自身是单列网格（grid-cols-1 = minmax(0,1fr)），把 stretch 一路传给 tile。 */}
      <div
        className="grid items-stretch gap-3 rounded-2xl p-3 ring-1 ring-inset ring-ember-500/15"
        style={{
          gridTemplateColumns: `repeat(${limit}, minmax(0, 1fr))`,
          backgroundImage:
            "radial-gradient(120% 90% at 50% 0%, rgb(var(--ember-500-rgb) / 0.10), transparent 60%)",
        }}
      >
        {slots.map((g, i) =>
          g === null ? (
            <EmptySlot key={`empty-${i}`} onClick={onEmptySlotClick} />
          ) : pageKinds.includes(g.kind) ? (
            <div
              key={g.id}
              className="grid grid-cols-1 rounded-xl shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.25),0_0_28px_rgb(var(--ember-500-rgb)/0.12)]"
            >
              <FeedInFlightTile generation={g} onTerminal={onTerminal} />
            </div>
          ) : (
            <ForeignSlot key={g.id} generation={g} />
          ),
        )}
      </div>
    </section>
  );
}

function EmptySlot({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label="空炉位，可再开一单"
      onClick={onClick}
      className="group flex aspect-video flex-col items-center justify-center gap-2 self-stretch justify-self-stretch rounded-xl border border-dashed border-fg-subtle/25 text-fg-subtle transition-colors duration-instant hover:border-ember-500/40 hover:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-current">
        <Plus size={14} strokeWidth={1.75} />
      </span>
      <span className="text-2xs">空炉位 · 可再开一单</span>
    </button>
  );
}

/** 别的页面开的在途任务：不订 SSE，只按 created_at 走秒 + 「去看看」。 */
function ForeignSlot({ generation }: { generation: Generation }) {
  const navigate = useNavigate();
  const startedAt = generation.started_at ?? generation.queued_at ?? generation.created_at;
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const n = Number(generation.params.n ?? 1);
  const title =
    generation.kind === "text_to_image" && n > 1
      ? `${generationKindLabel(generation.kind)} · ${n} 张`
      : generationKindLabel(generation.kind);
  return (
    <div
      data-feed-id={generation.id}
      className="relative flex aspect-video flex-col items-center justify-center gap-1 self-stretch justify-self-stretch rounded-xl border border-border/60 bg-surface-2/70 px-3 pb-9 pt-3 text-center"
    >
      <p className="text-2xs font-semibold uppercase tracking-[0.14em] text-fg-subtle">{title}</p>
      <p className="font-display text-lg font-extrabold leading-tight tabular text-fg">{formatElapsedSince(startedAt)}</p>
      <p className="text-2xs font-semibold text-fg-muted">{statusLabel(generation.status)}</p>
      <button
        type="button"
        onClick={() => navigate(generationProgressPath(generation))}
        className="mt-1 inline-flex items-center gap-1 rounded-full border border-ember-500/30 px-2.5 py-0.5 text-2xs text-ember-text transition-colors duration-instant hover:bg-ember-500/10"
      >
        去看看
        <ArrowRight size={11} strokeWidth={1.75} />
      </button>
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 rounded-b-xl bg-gradient-to-t from-bg/70 to-transparent px-3 py-2">
        <ProviderIcon modelId={generation.model_id} size={10} />
        <p className="min-w-0 flex-1 truncate text-2xs text-fg-muted">{generation.prompt}</p>
      </div>
    </div>
  );
}
