import { useEffect, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ArrowRight, FileText, Flame, Image as ImageIcon, Film, Music2, UserRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useGenerationSSE } from "../../features/text-to-image/hooks/useGenerationSSE";
import type { Generation } from "../../lib/types";
import {
  formatElapsedSince,
  inFlightRefetchInterval,
  useInFlightGenerations,
} from "../generations/inFlight";
import { generationProgressPath, isGenerationInFlight } from "../generations/routes";
import { ProviderIcon } from "./forge";

export { inFlightRefetchInterval };

function kindMeta(kind: Generation["kind"]) {
  if (kind === "text_to_image") {
    return { title: "图片生成", Icon: ImageIcon };
  }
  if (kind === "digital_human") {
    return { title: "数字人合成", Icon: UserRound };
  }
  if (kind === "text_to_speech") {
    return { title: "语音生成", Icon: Music2 };
  }
  if (kind === "text_generation") {
    return { title: "文本生成", Icon: FileText };
  }
  return { title: "视频生成", Icon: Film };
}

interface InFlightCardProps {
  generation: Generation;
  /** 父级 15s tick，让 elapsed 文案重渲染。 */
  nowTick: number;
  onView: (generation: Generation) => void;
}

/**
 * popover 内单条任务卡片。订阅 SSE，按 asset_added 事件计数渲染 X/N 进度。
 * Worker 是 loop 末尾才一次性写 output_asset_ids，所以 REST 轮询看不到中间进度——
 * 只有 SSE 能渲染「第 X 张已落」的实时画面。
 */
function InFlightCard({ generation, nowTick, onView }: InFlightCardProps) {
  const { events } = useGenerationSSE(generation.id);
  const { title, Icon } = kindMeta(generation.kind);
  const startedAt =
    generation.started_at ?? generation.queued_at ?? generation.created_at;
  void nowTick;

  const n = Math.max(1, Number(generation.params.n ?? 1));
  // t2v / 单图不显进度（视觉冗余）。多图才 dot row。
  const showProgress = generation.kind === "text_to_image" && n >= 2;
  // SSE asset_added 计数；clamp 防上游 total mismatch。
  const completed = Math.min(
    n,
    events.filter((e) => e.type === "asset_added").length,
  );

  return (
    <div className="rounded-md px-2.5 py-2.5 transition-colors duration-instant hover:bg-surface-2">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-2 text-fg-muted">
          <Icon size={15} strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium text-fg">{title}</span>
            <span className="rounded-full border border-spark-500/25 bg-spark-500/10 px-1.5 py-0.5 text-2xs font-medium text-spark-text">
              {generation.status === "queued" ? "排队中" : "锻造中"}
            </span>
            <span className="text-[10px] text-fg-subtle">
              {formatElapsedSince(startedAt)}
            </span>
          </div>
          <span className="mt-1 inline-flex max-w-full items-center gap-1.5">
            <ProviderIcon modelId={generation.model_id} size={10} />
            <span className="truncate font-mono text-[10px] text-fg-subtle">
              {generation.model_id}
            </span>
          </span>
          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-fg-muted">
            {generation.prompt}
          </p>
          {showProgress && (
            <div className="mt-2 flex items-center gap-2">
              <div
                className="flex gap-1"
                role="progressbar"
                aria-label={`${completed} / ${n} 张已生成`}
                aria-valuenow={completed}
                aria-valuemin={0}
                aria-valuemax={n}
              >
                {Array.from({ length: n }, (_, i) => (
                  <span
                    key={i}
                    className={
                      "h-2 w-5 rounded-sm transition-colors duration-medium " +
                      (i < completed
                        ? "bg-ember-500"
                        : "bg-surface-3 border border-border/40")
                    }
                  />
                ))}
              </div>
              <span className="tabular text-2xs font-medium text-fg-muted">
                {completed} / {n} 张
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onView(generation)}
          className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-ember-500/[0.12] px-2.5 py-1 text-xs font-medium text-ember-text transition-colors duration-instant hover:bg-ember-500/20"
        >
          查看
          <ArrowRight size={12} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

export function InFlightTasksIndicator() {
  const [open, setOpen] = useState(false);
  const [nowTick, setNowTick] = useState(0);
  const navigate = useNavigate();
  const generationsQuery = useInFlightGenerations();

  const inFlight = useMemo(
    () => (generationsQuery.data ?? []).filter(isGenerationInFlight),
    [generationsQuery.data],
  );

  useEffect(() => {
    if (!open || inFlight.length === 0) return;
    const timer = window.setInterval(() => setNowTick((x) => x + 1), 15_000);
    return () => window.clearInterval(timer);
  }, [open, inFlight.length]);

  if (inFlight.length === 0) return null;

  function viewGeneration(generation: Generation) {
    setOpen(false);
    navigate(generationProgressPath(generation));
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid="in-flight-trigger"
          aria-label={`锻造中 ${inFlight.length} 个任务`}
          title={`锻造中 ${inFlight.length} 个任务`}
          className="relative flex h-9 w-9 items-center justify-center rounded-full text-fg-muted transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 data-[state=open]:bg-surface-2 data-[state=open]:text-fg"
        >
          <Flame size={18} strokeWidth={1.75} className="text-ember-text" />
          <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ember-500 px-1 text-[10px] font-semibold leading-none text-fg-on-ember shadow-[0_0_0_2px_var(--bg)]">
            {inFlight.length > 9 ? "9+" : inFlight.length}
          </span>
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 w-[calc(100vw-32px)] overflow-hidden rounded-lg bg-surface p-1.5 shadow-elev-3 sm:w-[390px]"
        >
          <div className="flex items-center justify-between px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">
              <Flame size={12} strokeWidth={1.75} className="text-ember-text" />
              后台任务
            </span>
            <span className="text-2xs text-fg-subtle">可切走，任务不会丢</span>
          </div>

          <div className="max-h-[420px] overflow-y-auto">
            {inFlight.map((generation) => (
              <InFlightCard
                key={generation.id}
                generation={generation}
                nowTick={nowTick}
                onView={viewGeneration}
              />
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
