import type { CanvasNode, CanvasNodeState, CanvasRunPreview, CanvasSnapshot, ModelIssue } from "../types";
import { modelOf, type GenerateNode } from "./generateNodes";
import type { ResolvedNodeModel } from "./modelCatalog";
import { nodeErrorText } from "./problemText";
import { pyStrip } from "./pyText";
import { feedsGenerate } from "./upstreamIndex";

export type StatusTone = "muted" | "busy" | "ok" | "warn" | "error";

/** 画布上有一批在跑、又说不出是哪个节点时（或本节点那批还在收尾）的说明；这个界面能做的只有等。 */
export const CANVAS_BUSY_NOTE = "画布正在运行，等这一批结束再生成";

const KIND_WORD: Readonly<Record<keyof CanvasRunPreview["counts"], string>> = {
  text: "文本生成",
  image: "图片生成",
  video: "视频生成",
  audio: "语音生成",
};

/** 卡片与浮层看状态时的附加情形（第三个参数可选，第 2 批的调用点不用改）。 */
export interface NodeViewOptions {
  /** 运行全部里还没开始、在等生成上游（第 3 批 C24）。 */
  waitingUpstream?: boolean;
  /** 所在运行正在停止：单节点运行 / 运行全部（B-8）。 */
  stopping?: "node" | "all";
}

export function hasUsableResult(state: CanvasNodeState | undefined): boolean {
  return !!state && state.output_asset_ids.length > 0 && !state.output_missing;
}

/**
 * 刚成功、这次的结果还没随读回到达（成功事件不带产出）：缓存里的产出、需要重新生成、作品已删都还是上一份的，
 * 卡片放占位，不按它们说话（终审观察）。
 */
export function isAwaitingOutput(state: CanvasNodeState | undefined): boolean {
  return state?.status === "succeeded" && !!state.awaiting_output;
}

/**
 * 主按钮（spec §7.9）：没有可用结果、或输入变了 →「生成此节点」（输入没变时服务端会沿用上次结果）；
 * 已有新鲜结果、上次失败 / 停止 / 跳过 →「重新生成」（一定再调用一次模型）。
 */
export function runAction(state: CanvasNodeState | undefined): { label: "生成此节点" | "重新生成"; force: boolean } {
  if (!state || state.status === "idle") return { label: "生成此节点", force: false };
  if (state.status === "failed" || state.status === "stopped" || state.status === "skipped") {
    return { label: "重新生成", force: true };
  }
  if (isAwaitingOutput(state) || (hasUsableResult(state) && !state.stale)) return { label: "重新生成", force: true };
  return { label: "生成此节点", force: false };
}

export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * 节点状态的一句话（浮层运行栏用）；elapsed = 提交给模型后过去的秒数。生成中的已用时间单独放在 timer：
 * 它每秒都变，运行栏把它放进读屏忽略的一段，播报区只在状态切换时变。
 * 运行在停止中时，还没交给模型的（排队、准备中、等上游）说正在取消 / 停止；已交给模型的照旧「生成中」（会照常完成）。
 */
export function statusLine(
  state: CanvasNodeState | undefined,
  elapsed: number,
  opts: NodeViewOptions = {},
): { tone: StatusTone; text: string; timer?: string } {
  const status = state?.status ?? "idle";
  const notStarted = status === "waiting" || (status === "running" && !state?.started_at);
  if (opts.stopping && notStarted) {
    return { tone: "muted", text: opts.stopping === "node" && status === "waiting" ? "正在取消排队…" : "正在停止…" };
  }
  if (opts.waitingUpstream && status === "running") return { tone: "muted", text: "等待中 · 上游生成完就开始" };
  if (status === "idle") return { tone: "muted", text: "还没有生成过" };
  if (status === "waiting") return { tone: "busy", text: "排队中 · 名额空出来就自动开始" };
  if (status === "running") {
    return state?.started_at
      ? { tone: "busy", text: "生成中", timer: `已用 ${formatElapsed(elapsed)}` }
      : { tone: "busy", text: "准备中" };
  }
  if (status === "failed") return { tone: "error", text: nodeErrorText(state?.error ?? null) };
  if (status === "stopped") return { tone: "muted", text: "已停止" };
  // 跳过的原因说出是哪个上游（/state 与事件都带）；没有原因时用通用说法
  if (status === "skipped") return { tone: "muted", text: state?.error ? nodeErrorText(state.error) : "上游没有生成成功，这次跳过了" };
  if (isAwaitingOutput(state)) return { tone: "ok", text: "已生成" };
  // 这时主按钮是「生成此节点」（没有可用结果），不说「重新生成」
  if (state?.output_missing) return { tone: "warn", text: "作品已删除或不可访问，需要再生成一次" };
  if (state?.stale) return { tone: "warn", text: "输入已变化，需要重新生成" };
  return { tone: "ok", text: status === "reused" ? "沿用了上次的结果" : "已生成" };
}

/** 预检通过时的一行小字：这次会调用哪些生成、各几次；全部沿用时说不再调用。 */
export function callsText(counts: CanvasRunPreview["counts"], reuse: number): string | null {
  const parts = (Object.keys(KIND_WORD) as Array<keyof typeof KIND_WORD>)
    .filter((kind) => counts[kind] > 0)
    .map((kind) => `${KIND_WORD[kind]} ${counts[kind]} 次`);
  if (parts.length > 0) return `将调用${parts.join("、")}`;
  return reuse > 0 ? "输入没变，会沿用上次的结果，不再调用模型" : null;
}

/** 模型区的提示：下线 / 无权 / 模式或图片不兼容（spec §6.4）。 */
export function modelNotice(resolved: ResolvedNodeModel, issue: ModelIssue | null): string | null {
  if (resolved.status === "unavailable") {
    return issue === "no_permission" ? "你当前无权使用这个模型，请换一个模型" : "这个模型已下线，请换一个模型";
  }
  return resolved.status === "incompatible" ? resolved.reason : null;
}

/** 卡片描边（spec §9.7）：生成中 / 排队、失败、需要重新生成（输入变了或作品没了）；等上游的不描边（C24）。 */
export function cardTone(state: CanvasNodeState | undefined, opts: NodeViewOptions = {}): "busy" | "failed" | "stale" | null {
  if (!state) return null;
  if (opts.waitingUpstream && state.status === "running") return null;
  if (state.status === "waiting" || state.status === "running") return "busy";
  if (state.status === "failed") return "failed";
  if (isAwaitingOutput(state)) return null;
  if (state.output_missing || (hasUsableResult(state) && state.stale)) return "stale";
  return null;
}

const ISSUE_BADGE: Readonly<Record<ModelIssue, string>> = {
  no_permission: "无权使用",
  offline: "模型已下线",
  incompatible: "模型不适用",
};

/**
 * 卡片头部的角标，一次一个：未选择模型 > 模型问题 > 等待中（运行全部里等上游）> 排队 / 准备中 / 生成中 > 失败 > 已停止 >
 * 已跳过 > 需要重新生成 > 沿用。
 * 与遮罩、浮层一句话同口径同序：运行已建、还没提交给模型时是「准备中」；已停止只出现在排队中被取消的节点上
 * （已提交给模型的点停止后照常出结果，记为成功）。
 */
export function badgeOf(
  node: GenerateNode,
  state: CanvasNodeState | undefined,
  opts: NodeViewOptions = {},
): { text: string; tone: "warn" | "busy" | "error" | "muted" } | null {
  if (modelOf(node) === null) return { text: "未选择模型", tone: "warn" };
  if (state?.model_issue) return { text: ISSUE_BADGE[state.model_issue], tone: "warn" };
  if (opts.waitingUpstream && state?.status === "running") return { text: "等待中", tone: "muted" };
  if (state?.status === "waiting") return { text: "排队中", tone: "busy" };
  if (state?.status === "running") return { text: state.started_at ? "生成中" : "准备中", tone: "busy" };
  if (state?.status === "failed") return { text: "失败", tone: "error" };
  if (state?.status === "stopped") return { text: "已停止", tone: "muted" };
  if (state?.status === "skipped") return { text: "已跳过", tone: "muted" };
  if (cardTone(state) === "stale") return { text: "需要重新生成", tone: "warn" };
  if (state?.status === "reused" && hasUsableResult(state)) return { text: "沿用", tone: "muted" };
  return null;
}

/** 输入节点还没有内容：文本只有空白、Dropdown 没选中、上传 / 资源库没有文件（与运行前检查「还没有内容」同口径）。 */
function inputEmpty(node: CanvasNode): boolean {
  switch (node.type) {
    case "text":
      return pyStrip(node.data.text) === "";
    case "dropdown":
      return !node.data.selected;
    case "upload":
    case "library":
      return node.data.asset_id === null;
    default:
      return false;
  }
}

/**
 * 输入节点卡片头部的「未填」（A-9）：内容为空、并且已经连向至少一个生成节点（运行时会被用到）。
 * 没连出去的空节点、便签、生成节点都不标。连线走按快照缓存的上游索引：200 张卡片一次写入后查表，不各扫一遍连线。
 */
export function isUnfilledInput(snapshot: CanvasSnapshot, nodeId: string): boolean {
  const node = snapshot.nodes[nodeId];
  return !!node && inputEmpty(node) && feedsGenerate(snapshot, nodeId);
}
