import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { ApiError } from "../../../lib/api";
import { userMessage } from "../../../lib/userMessage";
import { CanvasChanged, CanvasPreviewStale, CanvasRunRejected, createRunAll, previewRunAll, stopCanvasRun } from "../api";
import { useCanvasUiStore } from "../editor/CanvasEditorContext";
import { CANVAS_BUSY_NOTE } from "../lib/nodeStatus";
import { RUN_ALL_NOT_SAVED } from "../lib/runAll";
import { markRunStarted } from "../lib/runStatus";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { CanvasRunPreview, CanvasState } from "../types";
import { canvasStateKey, patchRunEvent } from "./useCanvasState";
import { CANVAS_CHANGED_NOTE } from "./useRunNode";

export type RunAllPhase = "closed" | "checking" | "confirm" | "problems" | "starting";

export interface RunAll {
  phase: RunAllPhase;
  preview: CanvasRunPreview | null;
  /** 开始时发现设置有变化、换上了最新预览（弹窗顶部提示再确认）；再点「开始运行」即收起。 */
  stale: boolean;
  /**
   * 弹窗里的失败说明（开始运行没成功）。只在下一次点击（再点「开始运行」、重新打开）时收起，不随画布变化作废：
   * 「画布刚有改动」正出在画布被持续改动时，跟着变化作废会一闪即逝。
   */
  error: string | null;
  open: () => void;
  confirm: () => void;
  close: () => void;
  /** `onError`：这次停止没成功（运行照常进行）。 */
  stop: (runId: string, options?: { onError?: () => void }) => void;
  stopping: boolean;
}

class NotSaved extends Error {}

const NO_CALLS: CanvasRunPreview["counts"] = { text: 0, image: 0, video: 0, audio: 0 };

/** 运行全部（spec §7.3 / §9.3、第 3 批 C23）：先等写入落库 → 预检 → 弹窗确认 → 创建；过期则换上最新预览再确认。 */
export function useRunAll(canvasId: string): RunAll {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<RunAllPhase>("closed");
  const [preview, setPreview] = useState<CanvasRunPreview | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = canvasStateKey(canvasId);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key, exact: true });
  const show = (next: CanvasRunPreview) => {
    setPreview(next);
    setPhase(next.ok ? "confirm" : "problems");
  };

  const check = useMutation({
    mutationFn: async () => {
      if (!(await store.getState().whenSaved())) throw new NotSaved();
      return previewRunAll(canvasId);
    },
    onMutate: () => {
      setStale(false);
      setError(null);
      setPhase("checking");
    },
    onSuccess: show,
    onError: (e) => {
      setPhase("closed");
      ui.getState().showHint(e instanceof NotSaved ? RUN_ALL_NOT_SAVED : userMessage(e, "没能算出调用次数，请重试"));
    },
  });

  const start = useMutation({
    mutationFn: async (digest: string) => {
      if (!(await store.getState().whenSaved())) throw new NotSaved();
      return createRunAll(canvasId, digest);
    },
    onMutate: () => {
      // 已按最新次数再确认：「请再确认一次」收起；再次过期由 onError 重新标上
      setStale(false);
      setError(null);
      setPhase("starting");
    },
    onSuccess: (run) => {
      queryClient.setQueryData<CanvasState>(key, (state) => markRunStarted(state, run));
      setPhase("closed");
      refresh();
    },
    onError: (e) => {
      if (e instanceof CanvasPreviewStale) {
        setStale(true);
        show(e.preview);
      } else if (e instanceof CanvasRunRejected) {
        show({ ok: false, problems: e.problems, counts: preview?.counts ?? NO_CALLS, reuse: 0, preview_digest: null });
      } else if (e instanceof CanvasChanged) {
        setPhase("confirm");
        setError(CANVAS_CHANGED_NOTE);
      } else if (e instanceof ApiError && e.status === 409) {
        // 画布忙（别的页签刚开始了一批）：弹窗没有可做的了，关掉、提示，重读后顶栏换成那一批的状态
        setPhase("closed");
        ui.getState().showHint(CANVAS_BUSY_NOTE);
        refresh();
      } else if (e instanceof NotSaved) {
        setPhase("confirm");
        setError(RUN_ALL_NOT_SAVED);
      } else {
        setPhase("confirm");
        setError(userMessage(e, "没能开始运行，请重试"));
      }
    },
  });

  // 顶栏的定位回调挂着它：保持同一个引用
  const close = useCallback(() => setPhase((current) => (current === "starting" ? current : "closed")), []);

  const stopper = useMutation({
    mutationFn: (runId: string) => stopCanvasRun(canvasId, runId),
    // 回应里是停止中（或已结束）的运行：先写进缓存，「停止」不在重读回来前恢复可点
    onSuccess: (run) => patchRunEvent(queryClient, canvasId, "run", { run_id: run.id, status: run.status }),
    onError: (e) => ui.getState().showHint(userMessage(e, "没能停止，请重试")),
    onSettled: refresh,
  });

  return {
    phase,
    preview,
    stale,
    error,
    open: () => check.mutate(),
    confirm: () => {
      if (preview?.preview_digest) start.mutate(preview.preview_digest);
    },
    close,
    stop: (runId, options) => stopper.mutate(runId, options),
    stopping: stopper.isPending,
  };
}
