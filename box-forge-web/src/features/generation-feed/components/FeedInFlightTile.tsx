import { useEffect, useRef, useState } from "react";
import { getGeneration, useGenerationSSE } from "../../text-to-video/api";
import { getNarrative } from "../../../data/forgeNarratives";
import { prefersReducedMotion } from "../../../lib/motion";
import { statusLabel } from "../../../lib/statusLabels";
import type { Generation } from "../../../lib/types";
import { ProviderIcon } from "../../../shared/components/forge";
import { useGenerationProgress } from "../../../shared/hooks/useGenerationProgress";
import { MiniRing, type MiniRingAccent } from "../../../shared/loading";

/** 完成瞬间 ring snap + glow 的停留时长（沿用旧结果卡的 760ms，落卡编排按它排）。 */
export const FEED_RING_COMPLETE_HOLD_MS = 760;
const TERMINAL = new Set<Generation["status"]>(["succeeded", "partial", "failed", "cancelled"]);

/** 迷你环 / 状态标签的按 kind 取色：数字人 / 语音走 spark 蓝（区别于视频 / 图片的 ember 红）。 */
type Accent = MiniRingAccent;
function accentOf(kind: Generation["kind"]): Accent {
  return kind === "digital_human" || kind === "text_to_speech" ? "spark" : "ember";
}
/** 进度状态机依赖走 text-to-video 的 api 模块（测试按此模块 mock）。 */
const PROGRESS_DEPS = { getGeneration, useGenerationSSE };

interface Props {
  generation: Generation;
  /** 终态回调：latest 为最新行；witnessed=true 表示本卡亲眼看着 running→终态（父级据此做 forge-land / 首次成功 burst）。 */
  onTerminal: (latest: Generation, opts: { witnessed: boolean }) => void;
}

/**
 * 作品流里的紧凑在途 tile（spec 2026-08-27-generation-feed §3）：16:9 aurora 底 + 48px 迷你环 +
 * 状态 / 工序短句 / 已用时 + 一行 prompt。不放 RunningHint / trivia / 吉祥物（挪到表单 CTA 下）。
 * 16:9 是下限不是固定盒：不裁切（无 overflow-hidden），内容放不下时（1280px 视口炉位仅 225×127）
 * 让行高跟着内容长；根节点双轴 stretch，炉台网格里三个炉位因此等高。
 * 见证完成时 ring 做 760ms complete hold 再交给父级替换成结果 tile。
 * held tile 可能比列表晚最多一次 3s 轮询才显示终态（useGenerationProgress 以详情缓存为准；
 * SSE 在线时 done 会立刻失效详情），这是刻意的——过渡由 tile 自己走完。
 */
export function FeedInFlightTile({ generation, onTerminal }: Props) {
  const { current, elapsed, progress } = useGenerationProgress(generation, PROGRESS_DEPS);
  const statusTerminal = TERMINAL.has(current.status);
  const sawActiveRef = useRef(false);
  const reportedRef = useRef(false);
  const currentRef = useRef(current);
  const onTerminalRef = useRef(onTerminal);
  const [holding, setHolding] = useState(false);

  // 「latest ref」范式：只在 effect 里写 ref（渲染期写 ref 会被 react-hooks/refs 拦），
  // 每次 commit 后同步成最新值，供下面依赖 statusTerminal 的 effect 读取。
  useEffect(() => {
    currentRef.current = current;
    onTerminalRef.current = onTerminal;
  });

  useEffect(() => {
    if (!statusTerminal) sawActiveRef.current = true;
  }, [statusTerminal]);

  useEffect(() => {
    if (!statusTerminal || reportedRef.current) return;
    reportedRef.current = true;
    const latest = currentRef.current;
    const witnessed = sawActiveRef.current;
    const success =
      (latest.status === "succeeded" || latest.status === "partial") &&
      latest.output_asset_ids.length > 0;
    if (!witnessed || !success || prefersReducedMotion()) {
      onTerminalRef.current(latest, { witnessed });
      return;
    }
    setHolding(true);
    const t = window.setTimeout(() => {
      onTerminalRef.current(currentRef.current, { witnessed: true });
    }, FEED_RING_COMPLETE_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [statusTerminal]);

  const state: "queued" | "running" = current.status === "queued" ? "queued" : "running";
  const narrative = holding ? "出炉了" : getNarrative(state, progress, current.model_id);
  // hold 期间叙事已经在说「出炉了」，徽标必须跟着切到终态文案（succeeded→已出炉 /
  // partial→部分出炉），否则「锻造中 · 出炉了」自相矛盾。
  const statusText = holding ? statusLabel(current.status) : statusLabel(state);
  const n = Number(current.params.n ?? 1);
  const badgeLabel = current.kind === "text_to_image" && n > 1 ? `${statusText} · ${n} 张` : statusText;
  const accent = accentOf(current.kind);

  return (
    <div
      data-feed-id={generation.id}
      aria-busy={!holding}
      aria-label={`${badgeLabel} · ${narrative}`}
      className="forge-aurora-bg relative flex aspect-video flex-col items-center justify-center gap-1.5 self-stretch justify-self-stretch rounded-xl px-3 pb-9 pt-3 text-center ring-1 ring-inset ring-fg/[0.04]"
    >
      <MiniRing progress={holding ? 1 : progress} elapsed={elapsed} complete={holding} accent={accent} />
      <p
        className={
          "text-2xs font-semibold uppercase tracking-[0.16em] " +
          (accent === "spark" ? "text-spark-500" : "text-ember-text")
        }
      >
        {badgeLabel}
      </p>
      <p className="forge-aurora-narrative text-xs text-fg-muted">{narrative}</p>
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 rounded-b-xl bg-gradient-to-t from-bg/70 to-transparent px-3 py-2">
        <ProviderIcon modelId={current.model_id} size={10} />
        <p className="min-w-0 flex-1 truncate text-2xs text-fg-muted">{current.prompt}</p>
      </div>
    </div>
  );
}
