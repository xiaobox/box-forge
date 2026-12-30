import { memo, useEffect, useState } from "react";
import { getNarrative } from "../../data/forgeNarratives";

interface Props {
  /** ISO timestamp of generation.created_at — drives elapsed counter. */
  startedAt: string;
  /** Expected duration in seconds; used to map elapsed → narrative stage. T2I default 15s. */
  expectedSeconds?: number;
  /** Model id — selects provider-specific narrative copy. */
  modelId?: string;
  /** CSS aspect ratio, e.g. "1 / 1" or "16 / 9". Default square. */
  aspectRatio?: string;
  /** Per-cell stagger delay for entry animation, in ms. */
  delay?: number;
  className?: string;
}

/**
 * Premium loading tile for T2I result cells. Layered aurora gradient mesh
 * drifts in the background; a soft ember "core" pulses at center; elapsed
 * seconds + a stage-aware narrative ("起稿 · 构图" → "上色中…" → "细节修正")
 * give the user a feel for progress even though the API is sync. Inspired
 * by Grok / ChatGPT image-generation loading affordances, restyled to fit
 * the box-forge ember palette.
 */
export const ForgeAuroraTile = memo(function ForgeAuroraTile({
  startedAt,
  expectedSeconds = 15,
  modelId,
  aspectRatio = "1 / 1",
  delay = 0,
  className,
}: Props) {
  const [elapsed, setElapsed] = useState(() => {
    const start = new Date(startedAt).getTime();
    return Math.max(0, Math.round((Date.now() - start) / 1000));
  });

  useEffect(() => {
    const start = new Date(startedAt).getTime();
    const tick = () =>
      setElapsed(Math.max(0, Math.round((Date.now() - start) / 1000)));
    tick();
    const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
  }, [startedAt]);

  const progress = Math.min(elapsed / expectedSeconds, 0.95);
  const narrative = getNarrative("running", progress, modelId);

  return (
    <div
      className={
        "forge-land relative overflow-hidden rounded-xl ring-1 ring-inset ring-fg/[0.04] " +
        (className ?? "")
      }
      style={{ aspectRatio, animationDelay: `${delay}ms` }}
      aria-busy="true"
      aria-live="polite"
      aria-label={`正在锻造 · ${narrative}`}
    >
      <div className="forge-aurora-bg absolute inset-0" aria-hidden />

      <div className="relative flex h-full flex-col items-center justify-center gap-5 p-6">
        <div
          className="forge-aurora-pulse h-14 w-14 rounded-full"
          aria-hidden
        />

        <div className="text-center">
          <p className="font-display text-3xl font-extrabold leading-none tracking-tight text-fg tabular">
            {elapsed}
            <span className="ml-0.5 text-base font-bold text-fg-muted">s</span>
          </p>
          <p className="mt-3 text-2xs font-semibold uppercase tracking-[0.18em] text-ember-text">
            · 锻造中
          </p>
          <p className="forge-aurora-narrative mt-2 text-xs text-fg-muted">
            {narrative}
          </p>
        </div>
      </div>
    </div>
  );
});
