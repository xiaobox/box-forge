import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { QUERY_KEYS } from "../../lib/queryKeys";
import type { Generation, SSEEvent } from "../../lib/types";
import { friendlyRunningMessage } from "../notifications/runningMessage";

/**
 * 异步结果卡（视频 / 语音 / 数字人）共用的「进度状态机」——此前三张卡各写一遍：
 *   - SSE 事件流 + 3s 轮询双保险：任一先到终态即停止轮询
 *   - SSE `done` → 失效 ["generation", id] 让轮询立刻拿到终态行
 *   - isTerminal：SSE done 或 status 进入终态（succeeded / partial / failed / cancelled）
 *   - elapsed：从 created_at 起每秒累加，钳到 ≥0（created_at 是服务端时钟，客户端偏慢时差值为负，
 *     不钳会渲染成「-1s」）；succeeded / partial / failed 后停（cancelled 不停，
 *     与历史行为一致——cancelled 卡片不渲染计时，无用户可见差异）
 *   - progress / runningMessage：取最后一个 `status` 事件
 *
 * 只覆盖这五件；copyPrompt、完成时刻编排、终态渲染留在各卡。
 * getGeneration / useGenerationSSE 由调用方注入：三个 feature 各自 re-export 同一份实现，
 * 既有测试按 feature 模块 mock，注入式保持这些 mock 继续生效。
 */
export interface GenerationProgressDeps {
  getGeneration: (id: string) => Promise<Generation>;
  useGenerationSSE: (id: string) => { events: SSEEvent[] };
}

export interface GenerationProgress {
  /** 轮询到的最新行；未拿到前回退到传入的 generation。 */
  current: Generation;
  /** SSE 已收到 done。 */
  isDone: boolean;
  /** SSE done 或 status 已是终态。 */
  isTerminal: boolean;
  /** 自 created_at 起的秒数（运行中每秒更新）。 */
  elapsed: number;
  /** 最后一个 status 事件的 progress（0..1），没有则 null。 */
  progress: number | null;
  /** 最后一个 status 事件的 error_message 经 friendlyRunningMessage 归一。 */
  runningMessage: string | null;
}

const TERMINAL_STATUSES: ReadonlySet<Generation["status"]> = new Set([
  "succeeded",
  "partial",
  "failed",
  "cancelled",
]);
const POLL_INTERVAL_MS = 3000;

export function useGenerationProgress(
  generation: Generation,
  deps: GenerationProgressDeps,
): GenerationProgress {
  const { getGeneration: fetchGeneration, useGenerationSSE: useSSE } = deps;
  const { events } = useSSE(generation.id);
  const isDone = events.some((e) => e.type === "done");
  const queryClient = useQueryClient();
  const refreshed = useQuery({
    queryKey: [...QUERY_KEYS.generationDetail.key, generation.id],
    queryFn: () => fetchGeneration(generation.id),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s !== undefined && TERMINAL_STATUSES.has(s) ? false : POLL_INTERVAL_MS;
    },
  });
  const current = refreshed.data ?? generation;
  const failed = current.status === "failed";
  const succeeded = current.status === "succeeded";
  const partial = current.status === "partial";

  useEffect(() => {
    if (isDone) {
      queryClient.invalidateQueries({ queryKey: [...QUERY_KEYS.generationDetail.key, generation.id] });
    }
  }, [isDone, generation.id, queryClient]);

  const isTerminal = isDone || TERMINAL_STATUSES.has(current.status);

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (succeeded || partial || failed) return;
    const start = new Date(current.created_at).getTime();
    const tick = () => setElapsed(Math.max(0, Math.round((Date.now() - start) / 1000)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [current.created_at, succeeded, partial, failed]);

  const lastStatusEvent = [...events].reverse().find((e) => e.type === "status");
  const progress = (lastStatusEvent?.payload?.progress as number | undefined) ?? null;
  const runningMessage = friendlyRunningMessage(
    typeof lastStatusEvent?.payload?.error_message === "string"
      ? lastStatusEvent.payload.error_message
      : null,
  );

  return { current, isDone, isTerminal, elapsed, progress, runningMessage };
}
