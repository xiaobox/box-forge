import type { CanvasRun, CanvasRunDecision, CanvasRunPreview, CanvasState, RunAllReason } from "../types";
import { FINISHED_STATUSES } from "./runStatus";

export const RUN_ALL_NOT_SAVED = "还有修改没保存上，等保存好再运行";
export const RUN_ALL_BUSY_NOTE = "正在运行全部，等这一批结束再生成";
export const RUN_ALL_HERE_NOTE = "正在运行全部，可以在顶栏停止整批";

const ORDER = ["image", "video", "text", "audio"] as const;
const WORD: Readonly<Record<(typeof ORDER)[number], string>> = { image: "图片", video: "视频", text: "文本", audio: "语音" };

/** 调用次数确认的两行话（spec §7.3）：不显示金额；一次都不调用时说明会全部沿用（D14 照样弹）。 */
export function callsSummary(counts: CanvasRunPreview["counts"], reuse: number): { calls: string; reuse: string | null } {
  const parts = ORDER.filter((k) => counts[k] > 0).map((k) => `${WORD[k]} ${counts[k]} 次`);
  if (parts.length === 0) return { calls: "所有节点的输入都没变，会沿用上次结果，不会调用模型", reuse: null };
  return { calls: `将生成：${parts.join("、")}`, reuse: reuse > 0 ? `${reuse} 个节点沿用上次结果` : null };
}

const REASON: Readonly<Record<RunAllReason, string>> = {
  never: "还没有生成过",
  last_unfinished: "上次没有生成成功",
  result_unavailable: "上次的结果已删除",
  upstream: "上游这次要重新生成",
  changed: "输入变了",
};

export interface DecisionRow {
  nodeId: string;
  /** 按画布上现在的名字（预检后改名不改调用决定）；节点已不在画布上时用预检时的名字。 */
  name: string;
  /** 会生成的一行：「图片 · 输入变了」；沿用的为空。 */
  detail: string | null;
  /** 节点还在画布上：点名字能定位过去。 */
  locatable: boolean;
}

/** 确认弹窗「查看明细」的两组（2026-10-05）：会生成的（类别 · 原因）与沿用上次结果的，各按计划顺序。 */
export function decisionGroups(
  decisions: readonly CanvasRunDecision[],
  nodeName: (nodeId: string) => string | null,
): { calls: DecisionRow[]; reused: DecisionRow[] } {
  const row = (d: CanvasRunDecision): DecisionRow => {
    const current = nodeName(d.node_id);
    const parts = d.action === "call" ? [d.category ? WORD[d.category] : null, d.reason ? REASON[d.reason] : null] : [];
    const detail = parts.filter((part): part is string => !!part).join(" · ");
    return { nodeId: d.node_id, name: current ?? d.name, detail: detail || null, locatable: current !== null };
  };
  return {
    calls: decisions.filter((d) => d.action === "call").map(row),
    reused: decisions.filter((d) => d.action === "reuse").map(row),
  };
}

/**
 * 运行全部的进度：本批里已结束的节点数 / 计划节点数；单节点运行没有进度。运行中删掉的计划节点重读后不在状态里（状态只含
 * 画布上的生成节点），分子分母都不数它，收尾时不会停在 n − 1 / N（终审 M-2）；一个都不剩就不显示进度。
 */
export function runProgress(state: CanvasState | undefined, run: CanvasRun | null): { done: number; total: number } | null {
  if (!state || !run || run.trigger !== "all") return null;
  const plan = (run.plan ?? []).filter((id) => id in state.nodes);
  if (plan.length === 0) return null;
  const done = plan.filter((id) => {
    const node = state.nodes[id];
    return node.run_id === run.id && FINISHED_STATUSES.has(node.status);
  }).length;
  return { done, total: plan.length };
}

const STOPPING_LABEL = "正在停止 · 已交给模型的会照常完成";

/** 单节点 / 下游运行在生成哪个（顶栏状态句与开始时的读屏播报同一句）。 */
function generatingLabel(targetName: string | null): string {
  return targetName ? `正在生成「${targetName}」` : "画布正在运行";
}

/** 顶栏运行中的一句状态（C23）：停止中 → 运行全部的进度 → 单节点运行在生成哪个。 */
export function runningLabel(run: CanvasRun, progress: { done: number; total: number } | null, targetName: string | null): string {
  if (run.status === "stopping") return STOPPING_LABEL;
  if (run.trigger === "all" && progress) return `运行全部 · ${progress.done} / ${progress.total}`;
  return generatingLabel(targetName);
}

/**
 * 顶栏读屏播报（2026-10-05）：只在开始、停止、结束三个时刻说一句，进度数字变化不播。`prev` / `next` 是前后两次看到的
 * 进行中的运行（运行中或停止中），没有为 null；没有要播的返回 null。运行结束时状态里只剩「没有运行」，停没停过看结束前
 * 最后一次看到的是不是停止中；停止中与结束落在同一轮、没看到停止中时，`stopRequested`（本页对 `prev` 点过停止）也算停止。
 */
export function runAnnouncement(
  prev: CanvasRun | null,
  next: CanvasRun | null,
  progress: { done: number; total: number } | null,
  targetName: string | null,
  stopRequested = false,
): string | null {
  if (next && prev?.id === next.id) return prev.status !== "stopping" && next.status === "stopping" ? STOPPING_LABEL : null;
  if (next) {
    if (next.status === "stopping") return STOPPING_LABEL;
    if (next.trigger !== "all") return generatingLabel(targetName);
    return progress ? `运行全部已开始 · 共 ${progress.total} 个节点` : "运行全部已开始";
  }
  if (!prev) return null;
  if (prev.trigger !== "all") return "生成已结束";
  return prev.status === "stopping" || stopRequested ? "运行全部已停止" : "运行全部已结束";
}
