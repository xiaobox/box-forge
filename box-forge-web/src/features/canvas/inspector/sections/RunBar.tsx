import { useCallback, useEffect, useRef } from "react";
import { Button } from "../../../../shared/components/forge";
import { cx } from "../../../../shared/components/forge/utils";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useActiveRun, useNodeState, useWaitingUpstream } from "../../hooks/useCanvasState";
import { useElapsedSeconds } from "../../hooks/useElapsedSeconds";
import { useFocusHandoff } from "../../hooks/useFocusHandoff";
import { useFocusNode } from "../../hooks/useFocusNode";
import { useNodePreview } from "../../hooks/useNodePreview";
import { useRunNode } from "../../hooks/useRunNode";
import { CANVAS_BUSY_NOTE, callsText, runAction, statusLine, type StatusTone } from "../../lib/nodeStatus";
import { locateProblem } from "../../lib/problemFocus";
import { RUN_ALL_BUSY_NOTE, RUN_ALL_HERE_NOTE } from "../../lib/runAll";
import { isActive, isFinished } from "../../lib/runStatus";
import { useCanvasDocument } from "../../store/useCanvasDocument";
import { ProblemList } from "./ProblemList";

const TONE: Readonly<Record<StatusTone, string>> = {
  muted: "text-fg-subtle",
  busy: "text-spark-text",
  ok: "text-success",
  warn: "text-warning",
  error: "text-error",
};

/**
 * 浮层底部的运行栏（spec §7.9 / §9.4）：状态、主按钮、排队时取消、生成前问题。只读画布不挂。
 * 已交给模型的不提供停止（停了也会照常出结果，C10 ④）；只有排队中的能取消。
 * 一张画布同一时刻只有一个运行批次（K-4）：别的节点在生成时主按钮置灰，常显一句说明并可「去看看」；
 * 本节点那批还在收尾、或说不出是哪个节点在跑时同样置灰，只说等这一批结束。置灰时不说「将调用…」。
 * 本节点生成中不预检（问题清单此时不显示，每条运行事件都会让判断依据变化，白跑）；置灰时照查。
 * 运行全部进行中（C24）：本节点在本批里、还没结束 → 不给主按钮、不给取消排队（只能在顶栏停整批，D17）、不预检，
 * 说明可以在顶栏停止；不在本批或已结束 → 主按钮置灰，说明等这一批结束（不给「去看看」），照常预检。
 * 运行在停止中时，还没交给模型的说「正在取消排队…」（单节点运行）/「正在停止…」（运行全部）（B-8）。
 * 主按钮因为本节点开始运行而卸下时，焦点原在它上面就移到状态行，键盘用户不丢位置（B-3）。
 */
export function RunBar({ nodeId }: { nodeId: string }) {
  const { canvasId } = useCanvasEditor();
  const state = useNodeState(canvasId, nodeId);
  const activeRun = useActiveRun(canvasId);
  const runOpen = activeRun !== null && (activeRun.status === "running" || activeRun.status === "stopping");
  const runAll = runOpen && activeRun.trigger === "all";
  const inThisBatch = runAll && state?.run_id === activeRun.id;
  const busyHere = state ? isActive(state.status) : false;
  // 本节点生成中、或在运行全部的本批里还没结束：不预检（B-4 / C24）
  const preview = useNodePreview(canvasId, nodeId, !busyHere && !(inThisBatch && !isFinished(state)));
  const runner = useRunNode(canvasId, nodeId);
  const focusNode = useFocusNode();
  // 问题定位到别的节点时焦点跟进它的浮层（本浮层随之收起，焦点不能掉到页面上）
  const focusInto = useCallback((id: string) => focusNode(id, { focus: true }), [focusNode]);
  const elapsed = useElapsedSeconds(state?.status === "running" ? state.started_at : null);
  const waitingUpstream = useWaitingUpstream(canvasId, nodeId);
  const stopping = activeRun?.status === "stopping" ? (runAll ? "all" : "node") : undefined;
  const statusRef = useRef<HTMLParagraphElement>(null);
  const { ref: mainRef, onFocus: onMainFocus, take: takeMainFocus } = useFocusHandoff<HTMLButtonElement>();
  const otherTarget = runOpen && activeRun.target_node_id !== nodeId ? activeRun.target_node_id : null;
  // 选择器只返回基本值（返回新对象会让订阅每次写入都重渲染）
  const busyName = useCanvasDocument((s) => (otherTarget ? (s.snapshot.nodes[otherTarget]?.name ?? null) : null));

  // 点了主按钮被检查拦下：定位到第一条（上游问题定位到画布上的那个节点）
  useEffect(() => {
    const first = runner.problems?.[0];
    if (first) locateProblem(first, nodeId, focusInto);
  }, [runner.problems, nodeId, focusInto]);

  // 主按钮因为本节点开始运行而卸下（B-3）：用户最后的操作还停在它上面（点过之后没点别处、焦点没去别的元素），就把焦点
  // 移到状态行（useFocusHandoff：不靠失焦那一刻按钮是不是置灰判断，终审 N-1）
  useEffect(() => {
    if (!busyHere) return;
    const hadFocus = takeMainFocus();
    const active = document.activeElement;
    if (hadFocus && (!active || active === document.body || !active.isConnected)) statusRef.current?.focus();
  }, [busyHere, takeMainFocus]);

  // 有一批在跑、本节点又不在生成 / 排队：不能发起（包括本节点那批还在收尾）
  const blocked = runOpen && !busyHere;
  const goSeeId = blocked && otherTarget && busyName !== null ? otherTarget : null;
  const action = runAction(state);
  const line = statusLine(state, elapsed, { waitingUpstream, stopping });
  const problems = runner.problems ?? (preview.data && !preview.data.ok ? preview.data.problems : []);
  const calls = action.force ? "会再调用一次模型" : preview.data?.ok ? callsText(preview.data.counts, preview.data.reuse) : null;
  // 置灰时上面那句已说明原因；取消排队失败（本节点在排队）要照样说
  const error = blocked ? null : runner.error;
  const callsNote = busyHere || blocked || problems.length > 0 ? null : calls;

  return (
    <footer data-run-bar className="shrink-0 space-y-2 border-t border-border bg-surface p-3">
      {problems.length > 0 && !busyHere && <ProblemList nodeId={nodeId} problems={problems} />}
      {blocked && (
        <p data-busy-note className="text-xs text-fg-muted">
          {runAll ? RUN_ALL_BUSY_NOTE : goSeeId ? `「${busyName}」正在生成，完成后才能生成其他节点` : CANVAS_BUSY_NOTE}
        </p>
      )}
      {/* 已在停止中：状态行说「正在停止…」，不再说可以去顶栏停止 */}
      {runAll && busyHere && !stopping && (
        <p data-busy-note className="text-xs text-fg-muted">
          {RUN_ALL_HERE_NOTE}
        </p>
      )}
      <div className="flex items-center gap-2">
        <p
          ref={statusRef}
          tabIndex={-1}
          role="status"
          title={line.text}
          className={cx(
            "tabular line-clamp-2 min-w-0 flex-1 break-words rounded-sm text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
            TONE[line.tone],
          )}
        >
          {line.text}
          {/* 已用时间每秒都变：不进播报，读屏只在状态切换时读一次 */}
          {line.timer && <span aria-hidden="true"> · {line.timer}</span>}
        </p>
        {state?.status === "waiting" && activeRun && !runAll && (
          <Button
            variant="anvil"
            size="compact"
            className="shrink-0"
            loading={runner.pending}
            disabled={activeRun.status === "stopping"}
            onClick={() => runner.cancel(activeRun.id)}
          >
            取消排队
          </Button>
        )}
        {!busyHere && goSeeId && (
          <Button variant="anvil" size="compact" className="shrink-0" onClick={() => focusNode(goSeeId)}>
            去看看
          </Button>
        )}
        {!busyHere && (
          <Button
            variant="anvil"
            size="compact"
            className="shrink-0"
            disabled={blocked}
            loading={!blocked && runner.pending}
            ref={mainRef}
            onFocus={onMainFocus}
            onClick={() => runner.run(action.force)}
          >
            {action.label}
          </Button>
        )}
      </div>
      {error ? <p className="text-2xs text-error">{error}</p> : callsNote && <p className="text-2xs text-fg-subtle">{callsNote}</p>}
    </footer>
  );
}
