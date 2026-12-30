import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../../lib/api";
import { userMessage } from "../../../lib/userMessage";
import { CanvasChanged, CanvasRunRejected, createNodeRun, stopCanvasRun } from "../api";
import { CANVAS_BUSY_NOTE } from "../lib/nodeStatus";
import { isActive, markRunStarted } from "../lib/runStatus";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasProblem, CanvasState, NodeStateStatus } from "../types";
import { canvasStateKey, useCanvasStamp, useNodeState, useStampNow } from "./useCanvasState";

const NOT_SAVED = "还有修改没保存上，等保存好再生成";
const START_FAILED = "没能开始生成，请重试";
const CANCEL_FAILED = "没能取消排队，请重试";
/** 运行前检查期间画布一直在被改（409 canvas_changed）：单节点与运行全部共用这句。 */
export const CANVAS_CHANGED_NOTE = "画布刚有改动，请稍后再点一次";

class NotSaved extends Error {}

/**
 * 运行栏的一句说明，以及它什么时候作废（下一次点击也一律作废）：
 * stamp = 画布或运行状态有了变化（画布忙：重读后由运行栏的置灰说明接手，批次已结束就不再说）；
 * saved = 之后改动保存好了（没保存上）；status = 本节点状态离开当时那一种（开始 / 取消失败：
 * 随后节点被提交、出了结果、被别处跑起来，这句就与眼前状态对不上了）。
 * 「画布刚有改动」按 status：这句正出在画布被持续改动时，按画布变化作废会一闪即逝；留到下一次点击，
 * 本节点被别处跑起来才提前作废。
 */
type Notice =
  | { text: string; clears: "stamp"; stamp: string }
  | { text: string; clears: "saved"; seq: number; saveFailed: boolean }
  | { text: string; clears: "status"; status: NodeStateStatus };

export interface RunNode {
  run: (force: boolean) => void;
  cancel: (runId: string) => void;
  pending: boolean;
  /** 这次点击被运行前检查拦下的问题：画布或运行状态一有变化就不再显示，交给预检（同一个判断依据）。 */
  problems: CanvasProblem[] | null;
  error: string | null;
}

/** 生成此节点 / 重新生成 / 取消排队（spec §7.9）：先等写入全部落库，按点击那一刻的内容运行。 */
export function useRunNode(canvasId: string, nodeId: string): RunNode {
  const store = useCanvasDocStore();
  const queryClient = useQueryClient();
  const stamp = useCanvasStamp(canvasId);
  const seq = useCanvasDocument((s) => s.seq);
  const save = useCanvasDocument((s) => s.save);
  const nodeStatus = useNodeState(canvasId, nodeId)?.status ?? "idle";
  const [rejected, setRejected] = useState<{ problems: CanvasProblem[]; stamp: string } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // 状态一离开就丢掉（React「渲染期间调整 state」范式）：之后状态再转回来（别处又排了一次队）也不再显示
  if (notice?.clears === "status" && notice.status !== nodeStatus) setNotice(null);
  const key = canvasStateKey(canvasId);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key, exact: true });
  // 出结果那一刻的判断依据（点击后可能等过写入落库，不能用点击时的）
  const stampNow = useStampNow(canvasId);
  const statusNow = (): NodeStateStatus => queryClient.getQueryData<CanvasState>(key)?.nodes[nodeId]?.status ?? "idle";
  const start = useMutation({
    mutationFn: async (force: boolean) => {
      if (!(await store.getState().whenSaved())) throw new NotSaved();
      return createNodeRun(canvasId, nodeId, force);
    },
    onMutate: () => {
      setRejected(null);
      setNotice(null);
    },
    onSuccess: (run) => {
      // 别的节点的运行栏马上置灰、本节点标「准备中」，不等 300ms 后的整份重读；事件先到时不回退（markRunStarted）
      queryClient.setQueryData<CanvasState>(key, (state) => markRunStarted(state, run));
      refresh();
    },
    onError: (e) => {
      if (e instanceof CanvasRunRejected) setRejected({ problems: e.problems, stamp: stampNow() });
      else if (e instanceof NotSaved) {
        const doc = store.getState();
        setNotice({ text: NOT_SAVED, clears: "saved", seq: doc.seq, saveFailed: doc.save !== "saved" });
      } else if (e instanceof CanvasChanged) {
        // 检查期间画布一直在被改（另一个页签、自动保存）：不是画布忙，稍后再点即可
        setNotice({ text: CANVAS_CHANGED_NOTE, clears: "status", status: statusNow() });
      } else if (e instanceof ApiError && e.status === 409) {
        setNotice({ text: CANVAS_BUSY_NOTE, clears: "stamp", stamp: stampNow() });
        refresh();
      } else {
        // 失败回来时节点已被别处跑起来：这句与状态对不上，不说
        const status = statusNow();
        if (!isActive(status)) setNotice({ text: userMessage(e, START_FAILED), clears: "status", status });
      }
    },
  });
  const stop = useMutation({
    mutationFn: (runId: string) => stopCanvasRun(canvasId, runId),
    onMutate: () => setNotice(null),
    // 只在本节点还在排队时成立：随后重读到同样在排队就留着（可以再点一次），一离开排队就作废
    onError: (e) => {
      if (statusNow() === "waiting") setNotice({ text: userMessage(e, CANCEL_FAILED), clears: "status", status: "waiting" });
    },
    onSettled: refresh,
  });

  let error: string | null = null;
  if (notice?.clears === "status") error = notice.status === nodeStatus ? notice.text : null;
  else if (notice?.clears === "stamp") error = notice.stamp === stamp ? notice.text : null;
  else if (notice?.clears === "saved") {
    // 保存失败时等它恢复；当时已显示「已保存」（等的是被退回的改动）就等下一笔改动存上
    const resolved = save === "saved" && (notice.saveFailed || seq !== notice.seq);
    error = resolved ? null : notice.text;
  }
  return {
    run: (force) => start.mutate(force),
    cancel: (runId) => stop.mutate(runId),
    pending: start.isPending || stop.isPending,
    problems: rejected && rejected.stamp === stamp ? rejected.problems : null,
    error,
  };
}
