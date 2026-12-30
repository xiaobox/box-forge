import { Play, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FocusEvent } from "react";
import { Button } from "../../../shared/components/forge";
import { Hint } from "../components/Hint";
import { useActiveRun, useCanvasState, useRunProgress } from "../hooks/useCanvasState";
import { useFocusHandoff } from "../hooks/useFocusHandoff";
import { useFocusNode } from "../hooks/useFocusNode";
import { useRunAll } from "../hooks/useRunAll";
import { isGenerateNode } from "../lib/generateNodes";
import { locateProblem } from "../lib/problemFocus";
import { runAnnouncement, runningLabel } from "../lib/runAll";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasProblem, CanvasRun } from "../types";
import { useCanvasEditor } from "./CanvasEditorContext";
import { RunAllDialog } from "./RunAllDialog";

/** 浮层开合 180ms：定位节点后等浮层挂上再聚焦对应控件。 */
const FOCUS_FIELD_DELAY_MS = 220;

/**
 * 顶栏运行区（spec §9.3、第 3 批 C23）：没有运行时「运行全部」，有运行时状态句 +「停止」。
 * 读屏：状态句不是播报区（运行全部每结束一个节点就会变）；另有一块常驻的播报区，只在开始、停止、结束时写一句（2026-10-05）。
 */
export function RunAllControl() {
  const { canvasId } = useCanvasEditor();
  const activeRun = useActiveRun(canvasId);
  const progress = useRunProgress(canvasId);
  const hasGenerate = useCanvasDocument((s) => Object.values(s.snapshot.nodes).some(isGenerateNode));
  const targetName = useCanvasDocument((s) =>
    activeRun?.target_node_id ? (s.snapshot.nodes[activeRun.target_node_id]?.name ?? null) : null,
  );
  const store = useCanvasDocStore();
  const focusNode = useFocusNode();
  const runAll = useRunAll(canvasId);
  const { close } = runAll;
  const runRef = useRef<HTMLButtonElement>(null);
  // 「停止」持有焦点的记号：运行结束它卸下时，焦点交给「运行全部」而不掉到页面上（终审 M-1 / N-1）
  const { ref: stopRef, onFocus: onStopFocus, take: takeStopFocus } = useFocusHandoff<HTMLButtonElement>();
  /** 这次收起弹窗是为了定位问题：焦点交给浮层（约 0.2 秒后聚焦对应控件），不拉回顶栏。 */
  const locatingRef = useRef(false);
  /** 0.2 秒后去定位的计时器：这之前离开画布页就不再定位。 */
  const locateTimerRef = useRef<number | null>(null);
  /** 收起弹窗时程序把焦点还给「运行全部」：这一次不弹它的悬停说明（画布忙关弹窗时会和画布提示同屏）。 */
  const quietFocusRef = useRef(false);
  useEffect(() => {
    const timers = locateTimerRef;
    return () => {
      if (timers.current !== null) window.clearTimeout(timers.current);
    };
  }, []);
  const nodeName = useCallback((id: string) => store.getState().snapshot.nodes[id]?.name ?? null, [store]);
  const onLocate = useCallback(
    (problem: CanvasProblem) => {
      const subject = problem.subject || problem.node_id;
      locatingRef.current = !!subject;
      close();
      if (!subject) return;
      focusNode(subject);
      if (locateTimerRef.current !== null) window.clearTimeout(locateTimerRef.current);
      locateTimerRef.current = window.setTimeout(() => {
        locateTimerRef.current = null;
        // 问题记在别的节点上：焦点跟进那个节点的浮层
        locateProblem(problem, subject, (id) => focusNode(id, { focus: true }));
      }, FOCUS_FIELD_DELAY_MS);
    },
    [focusNode, close],
  );
  // 明细里点节点名：与点问题同一套收起与定位，只定位节点、不去找控件
  const onLocateNode = useCallback(
    (nodeId: string) => {
      locatingRef.current = true;
      close();
      focusNode(nodeId);
    },
    [focusNode, close],
  );
  const running = !!activeRun && (activeRun.status === "running" || activeRun.status === "stopping");
  const current = running ? activeRun : null;
  // 只认订阅到的「是否已读回」：进度、节点变化不让这里多渲染
  const loaded = useCanvasState(canvasId).isSuccess;
  /** 上一次看到的进行中的运行；还没读回过为 null（第一次读回只记下，打开时已在运行不播「已开始」）。 */
  const [seen, setSeen] = useState<{ run: CanvasRun | null } | null>(null);
  /**
   * 本页点过「停止」的运行（停止没成功就清掉）：停止回应已是结束、或停止中与结束同一轮到达时看不到停止中，结束时靠它说
   * 「已停止」。
   */
  const [stopAskedFor, setStopAskedFor] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  if (loaded && (seen === null || seen.run?.id !== current?.id || seen.run?.status !== current?.status)) {
    setSeen({ run: current });
    const stopRequested = !!seen?.run && seen.run.id === stopAskedFor;
    const text = seen && runAnnouncement(seen.run, current, progress, targetName, stopRequested);
    if (text) setAnnouncement(text);
  }
  /** 程序把焦点给「运行全部」，不弹它的悬停说明。focus() 同步派发获得焦点事件：标记只在这一次调用期间有效。 */
  const focusRunQuietly = useCallback(() => {
    quietFocusRef.current = true;
    runRef.current?.focus();
    quietFocusRef.current = false;
  }, []);
  // 弹窗收起后焦点回到顶栏：开始运行成功（「运行全部」已换成「停止」）给「停止」，取消 / 关闭回到「运行全部」
  const onDialogClosed = useCallback(
    (event: Event) => {
      event.preventDefault();
      if (locatingRef.current) {
        locatingRef.current = false;
        return;
      }
      if (stopRef.current) {
        stopRef.current.focus();
        return;
      }
      focusRunQuietly();
    },
    [focusRunQuietly, stopRef],
  );
  // 运行结束、「停止」卸下：用户最后的操作还停在它上面（点过 / Tab 到它之后没点别处、焦点没去别的元素），就安静地给
  // 「运行全部」（useFocusHandoff，与浮层运行栏 B-3 同一套）
  useEffect(() => {
    if (running) return;
    const hadFocus = takeStopFocus();
    const active = document.activeElement;
    if (hadFocus && (!active || active === document.body || !active.isConnected)) focusRunQuietly();
  }, [running, takeStopFocus, focusRunQuietly]);
  // 悬停说明在获得焦点时打开；阻止默认后它不再打开（只对本处的程序还焦点生效，键盘 Tab 过来照常弹）
  const onRunFocus = useCallback((event: FocusEvent) => {
    if (quietFocusRef.current) event.preventDefault();
  }, []);

  return (
    <>
      {running ? (
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-xs tabular-nums text-fg-muted">
            {runningLabel(activeRun, progress, targetName)}
          </span>
          <Button
            ref={stopRef}
            variant="anvil"
            size="sm"
            disabled={activeRun.status === "stopping"}
            loading={runAll.stopping}
            onFocus={onStopFocus}
            onClick={() => {
              const runId = activeRun.id;
              setStopAskedFor(runId);
              runAll.stop(runId, { onError: () => setStopAskedFor((asked) => (asked === runId ? null : asked)) });
            }}
            iconLeft={<Square size={13} strokeWidth={2} />}
          >
            停止
          </Button>
        </div>
      ) : (
        <Hint side="bottom" label={hasGenerate ? "按连线顺序生成全部节点，开始前先确认调用次数" : "画布上还没有生成节点"}>
          <span className="inline-flex" onFocus={onRunFocus}>
            <Button
              ref={runRef}
              variant="forge"
              size="sm"
              disabled={!hasGenerate}
              loading={runAll.phase === "checking"}
              onClick={runAll.open}
              iconLeft={<Play size={14} strokeWidth={2} />}
            >
              运行全部
            </Button>
          </span>
        </Hint>
      )}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
      {/* 两种状态下都挂在同一位置：开始运行成功、顶栏换成「停止」时，弹窗照常播完收起动画 */}
      <RunAllDialog
        runAll={runAll}
        nodeName={nodeName}
        onLocate={onLocate}
        onLocateNode={onLocateNode}
        onCloseAutoFocus={onDialogClosed}
      />
    </>
  );
}
