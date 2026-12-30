import type { CanvasNodeState, CanvasRun, CanvasState, NodeRunStatus, NodeStateStatus, RunStatus } from "../types";

export const NODE_RUN_TO_STATE: Record<NodeRunStatus, NodeStateStatus> = {
  pending: "running",
  submitted: "running",
  waiting: "waiting",
  succeeded: "succeeded",
  failed: "failed",
  skipped: "skipped",
  stopped: "stopped",
  reused: "reused",
};

const NODE_RUN_STATUSES = new Set(Object.keys(NODE_RUN_TO_STATE));
const RUN_STATUSES: ReadonlySet<string> = new Set<RunStatus>(["running", "stopping", "succeeded", "failed", "stopped"]);
const RUN_ENDED: ReadonlySet<string> = new Set<RunStatus>(["succeeded", "failed", "stopped"]);
/** 运行状态是不是已结束（成功、失败、已停止）。 */
export function isRunEnded(status: unknown): boolean {
  return typeof status === "string" && RUN_ENDED.has(status);
}

/** 节点这一次已经结束（成功、失败、跳过、停止、沿用）。 */
export const FINISHED_STATUSES: ReadonlySet<NodeStateStatus> = new Set(["succeeded", "failed", "skipped", "stopped", "reused"]);

/** 节点这一次已经结束，或还没有状态（运行全部的浮层：本批里没结束的不预检，C24）。 */
export function isFinished(state: CanvasNodeState | undefined): boolean {
  return !state || FINISHED_STATUSES.has(state.status);
}

/** 还在跑（排队或运行中）：按钮换成状态、卡片显示进度环。 */
export function isActive(status: NodeStateStatus): boolean {
  return status === "waiting" || status === "running";
}

function emptyNodeState(): CanvasNodeState {
  return {
    status: "idle",
    node_run_id: null,
    attempt: null,
    generation_id: null,
    started_at: null,
    output_asset_ids: [],
    output_media: null,
    error: null,
    stale: false,
    output_missing: false,
    model_issue: null,
    run_id: null,
  };
}

function errorOf(value: unknown): CanvasNodeState["error"] {
  if (typeof value !== "object" || value === null) return null;
  const { code, message } = value as { code?: unknown; message?: unknown };
  return typeof code === "string" && typeof message === "string" ? { code, message } : null;
}

/**
 * 推送来的运行事件先 patch 状态缓存（第一部分 C2）：卡片立刻换状态，产出 / 沿用 / 过期由随后的整份重读补齐。
 * 负载不认识、状态取值不认识、没有缓存时原样返回（不造数据）。节点事件要属于缓存里进行中的运行；缓存里
 * 没有进行中的运行时照常 patch（本页签刚发起、创建结果还没写进缓存，或别的页签发起的），由随后的重读校正。
 * 已是缓存里进行中的运行、节点却不在缓存里的（已从画布删掉）不补回来。
 */
export function applyRunEvent(
  state: CanvasState | undefined,
  type: string,
  payload: Record<string, unknown>,
): CanvasState | undefined {
  if (!state) return state;
  if (type === "run") {
    const { run_id: runId, status } = payload;
    if (!state.active_run || state.active_run.id !== runId) return state;
    if (typeof status !== "string" || !RUN_STATUSES.has(status)) return state;
    if (RUN_ENDED.has(status)) return { ...state, active_run: null };
    return { ...state, active_run: { ...state.active_run, status: status as RunStatus } };
  }
  if (type !== "node_run") return state;
  const { run_id: runId, node_id: nodeId, status } = payload;
  if (typeof runId !== "string" || (state.active_run && state.active_run.id !== runId)) return state;
  if (typeof nodeId !== "string" || typeof status !== "string" || !NODE_RUN_STATUSES.has(status)) return state;
  // 缓存已知这一批（开始时计划里的节点都写进了缓存），节点却不在缓存里：开始后的重读已把它去掉，即它已从画布删掉，
  // 不补回来（服务端照冻结的计划跑完它，但画布上已经没有它；补回来会让顶栏进度的分母一会儿多一个，终审 M-2）
  if (!(nodeId in state.nodes) && state.active_run?.id === runId) return state;
  const { awaiting_output: wasAwaiting, ...current } = state.nodes[nodeId] ?? emptyNodeState();
  const mapped = NODE_RUN_TO_STATE[status as NodeRunStatus];
  const next: CanvasNodeState = {
    ...current,
    status: mapped,
    run_id: runId,
    attempt: typeof payload.attempt === "number" ? payload.attempt : current.attempt,
    generation_id: typeof payload.generation_id === "string" ? payload.generation_id : current.generation_id,
    // 失败与跳过都带原因（跳过说明是哪个上游没成），浮层马上写明，不等整份重读
    error: mapped === "failed" || mapped === "skipped" ? errorOf(payload.error) : null,
    // 新一次运行开始（准备中 / 排队）清掉上次的计时；交给模型时开始计时（整份重读会换成服务端的提交时间）
    started_at:
      status === "pending" || status === "waiting"
        ? null
        : status === "submitted"
          ? current.status === "running" && current.started_at
            ? current.started_at
            : new Date().toISOString()
          : current.started_at,
  };
  // 成功事件不带产出：标上「结果还没到」，卡片放占位等下一次读回（同一批已成功的重复事件不改原样；其他状态去掉）
  if (mapped === "succeeded") {
    const repeated = current.status === "succeeded" && current.run_id === runId;
    if (repeated ? wasAwaiting : true) next.awaiting_output = true;
  }
  return { ...state, nodes: { ...state.nodes, [nodeId]: next } };
}

/**
 * 创建成功先写进缓存（C23 / 第 2 批终审 A-M-1）：顶栏立刻换成「停止」、计划里的卡片立刻变成运行中，不等重读。
 * 事件可能先于回应到达（沿用最快）：已经是这次运行的节点不动；这次运行在回应到达前已全部结束就不写运行；
 * 缓存里已是这次运行（可能已在停止中）就保留缓存的。状态还没取到时也先写上，节点状态由随后的重读补齐。
 */
export function markRunStarted(state: CanvasState | undefined, run: CanvasRun): CanvasState {
  const plan = run.plan ?? (run.target_node_id ? [run.target_node_id] : []);
  const nodes: Record<string, CanvasNodeState> = { ...(state?.nodes ?? {}) };
  let allDone = plan.length > 0;
  for (const id of plan) {
    const node = nodes[id];
    if (node?.run_id === run.id) {
      if (!FINISHED_STATUSES.has(node.status)) allDone = false;
      continue;
    }
    allDone = false;
    nodes[id] = { ...(node ?? emptyNodeState()), status: "running", started_at: null, error: null, run_id: run.id };
  }
  const current = state?.active_run ?? null;
  const activeRun = current?.id === run.id || allDone ? current : run;
  return { active_run: activeRun, nodes };
}

/**
 * 同一批里节点进度的先后：准备中 < 排队中 < 已交给模型 < 已结束。服务端同一批里只往前走（准备中 → 排队 → 提交 → 结束），
 * 所以同一批里更靠后的那一份更新。
 */
function progressRank(node: CanvasNodeState): number {
  if (FINISHED_STATUSES.has(node.status)) return 4;
  if (node.status === "running") return node.started_at ? 3 : 1;
  return node.status === "waiting" ? 2 : 0;
}

function cachedIsAhead(cached: CanvasNodeState | undefined, fetched: CanvasNodeState): cached is CanvasNodeState {
  if (!cached || !fetched.run_id || cached.run_id !== fetched.run_id) return false;
  if (typeof fetched.attempt === "number" && typeof cached.attempt === "number" && fetched.attempt > cached.attempt) return false;
  // 两边都已结束时次序相同、取读回的：同一批里服务端更正了结果（已成功 → 失败）以服务端为准
  return progressRank(cached) > progressRank(fetched);
}

/**
 * 整份重读读回的是发出时的快照：之后到达、已经 patch 进缓存的运行事件不能被它退回（第 3 批终审 I-1）。读回后与当时的缓存合并：
 * - 节点：同一批（run_id 相同、读回的尝试次数不更新）里缓存的进度更靠后，保留缓存的状态、计时、原因、生成与次数
 *   （以及「结果还没到」的标记）；
 *   产出、需要重新生成、作品已删、模型问题等仍取读回的。两边都已结束、读回的更靠后或一样、批次不同（新一批或旧一批）、
 *   缓存里没有这个节点，一律取读回的。节点集合以读回的为准（已从画布删掉的不留）。
 * - 进行中的运行：读回的运行已经结束过（endedRuns）→ 不复活（缓存里是之后开始的另一批就留着那一批）；同一批缓存已是
 *   停止中、读回仍是运行中 → 保留停止中。其余取读回的。
 * 服务端同一批里只往前走、结束的运行不会再开始，所以这样合并对任何一次读回都成立：就绪帧、新一批、换画布（各自一个缓存键）
 * 的读回照样整份覆盖，只有同一批里比缓存旧的那几项不覆盖。没有要保留的就原样返回读回的那一份。
 */
export function keepNewer(cached: CanvasState | undefined, fetched: CanvasState, endedRuns: ReadonlySet<string>): CanvasState {
  if (!cached) return fetched;
  let nodes = fetched.nodes;
  for (const [id, node] of Object.entries(fetched.nodes)) {
    const mine = cached.nodes[id];
    if (!cachedIsAhead(mine, node)) continue;
    if (nodes === fetched.nodes) nodes = { ...fetched.nodes };
    nodes[id] = {
      ...node,
      status: mine.status,
      started_at: mine.started_at,
      error: mine.error,
      generation_id: mine.generation_id,
      attempt: mine.attempt,
      ...(mine.awaiting_output ? { awaiting_output: true } : {}),
    };
  }
  let activeRun = fetched.active_run;
  const cachedRun = cached.active_run;
  if (activeRun && endedRuns.has(activeRun.id)) {
    activeRun = cachedRun && cachedRun.id !== activeRun.id && !endedRuns.has(cachedRun.id) ? cachedRun : null;
  } else if (activeRun && cachedRun?.id === activeRun.id && cachedRun.status === "stopping" && activeRun.status === "running") {
    activeRun = { ...activeRun, status: "stopping" };
  }
  return nodes === fetched.nodes && activeRun === fetched.active_run ? fetched : { active_run: activeRun, nodes };
}
