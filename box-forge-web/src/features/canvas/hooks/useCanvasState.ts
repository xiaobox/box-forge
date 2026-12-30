import { hashKey, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { getCanvasState } from "../api";
import { runProgress } from "../lib/runAll";
import { applyRunEvent, isRunEnded, keepNewer } from "../lib/runStatus";
import { hasGenerateUpstream } from "../lib/upstreamIndex";
import { RunInputsVersionContext } from "../store/runInputsVersion";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasNodeState, CanvasRun, CanvasState } from "../types";

const STATE_STALE_MS = 30_000;
/** 有进行中的运行时的兜底重读间隔（事件是主通道）。 */
const ACTIVE_POLL_MS = 20_000;
/** 运行事件后整份重读的防抖。 */
const REFETCH_DEBOUNCE_MS = 300;
/** 运行事件一直来时，从这一串第一次排重读算起最多隔这么久也要重读一次（C22）。 */
const REFETCH_MAX_WAIT_MS = 1500;
/** 防抖到期时等在路上的那次读最多等这么久：它挂住（网络半断）时退回「先取消再失效」，整份重读不至于一直停摆。 */
const STALLED_READ_MS = REFETCH_MAX_WAIT_MS * 4;
/** 画布写入被服务端确认后整份重读的防抖（改提示词、连线等之后，服务端算的「需要重新生成」要跟上；连续编辑合成一次）。 */
const DOC_REFETCH_DEBOUNCE_MS = 1000;
/** 顶栏在途列表的节流：第一个新生成立即重读，之后这段时间内新出现的合并成一次（C22）。 */
const IN_FLIGHT_THROTTLE_MS = 1000;

export function canvasStateKey(canvasId: string) {
  return [...QUERY_KEYS.canvasState.key, canvasId] as const;
}

/** 已结束的运行（事件或停止回应说它结束了），按查询客户端记、只增不删（运行 id 全局唯一）：之后落地的旧读回不再把它当成进行中。 */
const endedRunsByClient = new WeakMap<QueryClient, Set<string>>();

function endedRuns(queryClient: QueryClient): Set<string> {
  let ended = endedRunsByClient.get(queryClient);
  if (!ended) {
    ended = new Set();
    endedRunsByClient.set(queryClient, ended);
  }
  return ended;
}

function rememberEndedRun(queryClient: QueryClient, type: string, payload: Record<string, unknown>) {
  if (type === "run" && typeof payload.run_id === "string" && isRunEnded(payload.status)) endedRuns(queryClient).add(payload.run_id);
}

/** 运行事件（推送来的、停止接口的回应）写进状态缓存：先记下结束了的运行，再 patch。 */
export function patchRunEvent(queryClient: QueryClient, canvasId: string, type: string, payload: Record<string, unknown>) {
  rememberEndedRun(queryClient, type, payload);
  queryClient.setQueryData<CanvasState>(canvasStateKey(canvasId), (state) => applyRunEvent(state, type, payload));
}

function stateQuery(canvasId: string) {
  return {
    queryKey: canvasStateKey(canvasId),
    // 读回后同步与这一刻的缓存合并（这中间插不进推送事件）：读发出之后到达的运行事件不被这份旧快照退回（终审 I-1，规则见 keepNewer）
    queryFn: async ({ client }: { client: QueryClient }) => {
      const fetched = await getCanvasState(canvasId);
      return keepNewer(client.getQueryData<CanvasState>(canvasStateKey(canvasId)), fetched, endedRuns(client));
    },
    staleTime: STATE_STALE_MS,
    refetchInterval: (query: { state: { data?: CanvasState } }) => (query.state.data?.active_run ? ACTIVE_POLL_MS : false),
  } as const;
}

/**
 * 不连服务端的只读画布（模版预览，第 4 批 C49）：运行状态由调用方按示例构造好放进来，读状态的几处都从这里取、
 * 第一帧就有、不发 /state 请求、不轮询。编辑页与只读查看不给（null），照常读服务端状态。
 */
export const StaticCanvasStateContext = createContext<CanvasState | null>(null);

function useStateQuery(canvasId: string) {
  const fixed = useContext(StaticCanvasStateContext);
  const live = stateQuery(canvasId);
  return {
    ...live,
    // 静态状态按「这一份状态」分键（stateVersion：同一份对象同一个号）：假画布 id 只带模版 id + 版本，详情重取回来
    // 版本不变、模型问题变了时，换上的新状态不能被缓存里的旧份挡住（initialData 只在缓存为空时生效）
    queryKey: fixed ? ([...live.queryKey, "static", stateVersion(fixed)] as const) : live.queryKey,
    queryFn: fixed ? async () => fixed : live.queryFn,
    initialData: fixed ?? undefined,
    staleTime: fixed ? Infinity : live.staleTime,
    refetchInterval: fixed ? (false as const) : live.refetchInterval,
  };
}

export function useCanvasState(canvasId: string) {
  return useQuery(useStateQuery(canvasId));
}

const stateVersions = new WeakMap<CanvasState, number>();
let lastStateVersion = 0;

/**
 * 运行状态内容的版本号：同一份数据同一个号，换了一份才换号；没有数据为 0。TanStack 对内容没变的重读保持同一份数据
 * （结构共享），所以只有内容真变了（运行事件 patch、重读读到新状态）才换号——写入确认后的那次重读读回一样的内容，不算变化。
 */
export function stateVersion(state: CanvasState | undefined): number {
  if (!state) return 0;
  let version = stateVersions.get(state);
  if (version === undefined) {
    lastStateVersion += 1;
    version = lastStateVersion;
    stateVersions.set(state, version);
  }
  return version;
}

/**
 * 「画布有没有变」的判断依据：影响检查结果的确认版本（CanvasDocProvider 的计数器；局部渲染没有它时是已确认的 seq）
 * + 运行状态内容的版本号。
 */
export function canvasStamp(inputsVersion: number, stateVersionNumber: number): string {
  return `${inputsVersion}:${stateVersionNumber}`;
}

/** 影响检查结果的确认版本：挪位置、改尺寸不加（C22）；没有 CanvasDocProvider 的局部渲染退回已确认的 seq。 */
function useInputsVersion(): number {
  const counter = useContext(RunInputsVersionContext);
  // 有计数器时不订阅 seq：拖动之类的确认不让用到依据的组件多渲染
  const seq = useCanvasDocument((s) => (counter ? 0 : s.seq));
  const subscribe = useCallback((listener: () => void) => counter?.subscribe(listener) ?? (() => {}), [counter]);
  const version = useSyncExternalStore(subscribe, () => counter?.get() ?? -1);
  return counter ? version : seq;
}

/**
 * 当前的判断依据：预检何时重查、被拦下的问题与运行栏说明何时作废，都按它（同一个口径，不会一个变了另一个没变；
 * 只看影响生成结果的写入，C22）。
 */
export function useCanvasStamp(canvasId: string): string {
  return canvasStamp(useInputsVersion(), stateVersion(useCanvasState(canvasId).data));
}

/** 不在渲染里取当前判断依据（结果回来时用；点击后可能等过写入落库，不能用点击时的）。 */
export function useStampNow(canvasId: string): () => string {
  const counter = useContext(RunInputsVersionContext);
  const store = useCanvasDocStore();
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      canvasStamp(
        counter?.get() ?? store.getState().seq,
        stateVersion(queryClient.getQueryData<CanvasState>(canvasStateKey(canvasId))),
      ),
    [counter, store, queryClient, canvasId],
  );
}

/** 只订阅一个节点的状态：别的节点状态变了，这张卡片不重渲染（select 结果按结构比较）。 */
export function useNodeState(canvasId: string, nodeId: string): CanvasNodeState | undefined {
  return useQuery({ ...useStateQuery(canvasId), select: (s: CanvasState) => s.nodes[nodeId] }).data;
}

export function useActiveRun(canvasId: string): CanvasRun | null {
  return useQuery({ ...useStateQuery(canvasId), select: (s: CanvasState) => s.active_run }).data ?? null;
}

/** 运行全部的本批里、还没交给模型（准备中）：「等待上游」的前一半（C24）。 */
function notStartedInRunAll(s: CanvasState, nodeId: string): boolean {
  const run = s.active_run;
  const node = s.nodes[nodeId];
  return !!run && run.trigger === "all" && node?.run_id === run.id && node.status === "running" && !node.started_at;
}

/** 另一半：有生成节点连进来。只在前一半成立时查按快照缓存的上游索引，不扫全部连线。 */
function useHasGenerateUpstream(nodeId: string, when: boolean): boolean {
  return useCanvasDocument((s) => when && hasGenerateUpstream(s.snapshot, nodeId));
}

/** 运行全部里还没开始、且有生成节点连进来：「等待上游」（第 3 批 C24）。没有生成上游的仍是「准备中」。 */
export function useWaitingUpstream(canvasId: string, nodeId: string): boolean {
  const notStarted =
    useQuery({ ...useStateQuery(canvasId), select: (s: CanvasState) => notStartedInRunAll(s, nodeId) }).data ?? false;
  return useHasGenerateUpstream(nodeId, notStarted);
}

/**
 * 生成节点卡片的那一份订阅：本节点状态与「等待上游」共用一个状态查询观察者（每张卡片仍只挂一个）。
 * 选择器结果按结构比较：别的节点状态变了，这张卡片不重渲染。
 */
export function useGenerateNodeView(
  canvasId: string,
  nodeId: string,
): { state: CanvasNodeState | undefined; waitingUpstream: boolean } {
  const view = useQuery({
    ...useStateQuery(canvasId),
    select: (s: CanvasState) => ({ state: s.nodes[nodeId], notStarted: notStartedInRunAll(s, nodeId) }),
  }).data;
  const waitingUpstream = useHasGenerateUpstream(nodeId, view?.notStarted ?? false);
  return { state: view?.state, waitingUpstream };
}

/** 运行全部的进度（顶栏）：选择器返回基本值组成的对象，结构比较，进度没变不重渲染。 */
export function useRunProgress(canvasId: string): { done: number; total: number } | null {
  return useQuery({ ...useStateQuery(canvasId), select: (s: CanvasState) => runProgress(s, s.active_run) }).data ?? null;
}

/** 所有节点当前结果的作品 id（排序、逗号连接）：素材预览按它补取卡片上的结果图。 */
export function useOutputIdsKey(canvasId: string): string {
  return (
    useQuery({
      ...useStateQuery(canvasId),
      select: (s: CanvasState) =>
        [...new Set(Object.values(s.nodes).flatMap((n) => n.output_asset_ids))].sort().join(","),
    }).data ?? ""
  );
}

/** 编辑页交给 CanvasDocProvider 的运行事件处理器。 */
export interface RunEventHandlers {
  onTransient: (type: string, payload: Record<string, unknown>) => void;
  /** 事件流就绪帧（首连与重连都有）：订阅已生效，立即整份重读。 */
  onReady: () => void;
  /**
   * 已确认的画布改到了影响生成结果的内容（自己的写入被确认、别的页签的写入到达；挪位置、改名不算）：约 1 秒后整份重读
   * （服务端重算「需要重新生成」）。
   */
  onDocConfirmed: () => void;
  /** 停用之后再启用（StrictMode 先卸后挂、同一组处理器重新挂上）。 */
  activate: () => void;
  /** 停用：清掉排着的重读，之后的事件与就绪帧都不再理会。 */
  dispose: () => void;
}

/**
 * 画布推送上的运行事件（第一部分 C2）：先 patch 缓存，再防抖整份重读；事件流每条连接的就绪帧到了立即重读——
 * 运行事件不补放，首次读状态到订阅生效之间、断开期间漏掉的只能靠重读补上。编辑页建一次，交给 CanvasDocProvider。
 * 画布写入改到影响生成结果的内容、被确认后也防抖重读（「需要重新生成」是服务端按文档算的）。运行事件与写入各自防抖、
 * 共用一个定时器：到期早的那次重读同时满足两者（重读时服务端已经有这两类变化），运行事件的 300ms 不被写入推迟。
 * 运行事件一直来时，从这一串第一次排重读算起最多 1.5 秒也要重读一次，卡片的产出与「需要重新生成」不等事件全部停下。
 * 防抖到期时不取消在路上的读（运行全部时事件来得比重读往返快，取消会让重读一直落不了地）：正在读就等它读完再读一次。
 * 那次读是发出时的快照，落地时与缓存按批次合并（keepNewer），不把之后到达的事件退回去（终审 I-1）。
 * 只有就绪帧与「缓存里还没有的运行」先取消在路上的读再失效：首读可能早于订阅、早于事件，直接失效会并进那次读，
 * 取消后才真正重新请求（第 2 批 C2）。
 * 顶栏在途列表只在节点进入「已提交」时重读：同一个生成只触发一次（重连补发、整份重读后重复到达不算），第一个立即、
 * 之后 1 秒内新出现的合并成一次，不取消在路上的读（C22）。
 */
export function createRunEventHandlers(queryClient: QueryClient, canvasId: string): RunEventHandlers {
  const key = canvasStateKey(canvasId);
  const hash = hashKey(key);
  let timer: number | null = null;
  // 两类原因各自的到期时间（各自防抖）；定时器按早的那个排
  const due: { run: number | null; doc: number | null } = { run: null, doc: null };
  /** 这一串运行事件里第一次排重读的时刻：最长等待从它算。 */
  let firstRunAt: number | null = null;
  /** 防抖到期时正有一次读在路上：等它读完再读一次（不取消它）。 */
  let afterIdle: (() => void) | null = null;
  /** 等满 STALLED_READ_MS 还没读完就不再等。 */
  let stallTimer: number | null = null;
  let disposed = false;
  const clearTimer = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    due.run = null;
    due.doc = null;
    firstRunAt = null;
  };
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: key, exact: true });
  const stopWaiting = () => {
    afterIdle?.();
    afterIdle = null;
    if (stallTimer !== null) window.clearTimeout(stallTimer);
    stallTimer = null;
  };
  const waitForIdle = () => {
    if (afterIdle) return;
    // 从开始等算起：那次读挂住了就退回先取消再失效（refetchNow 会先清掉这里的等待）
    stallTimer = window.setTimeout(() => refetchNow(), STALLED_READ_MS);
    afterIdle = queryClient.getQueryCache().subscribe((event) => {
      if (event.query.queryHash !== hash) return;
      // 查询被回收（页面卸载后过期）：不再等，订阅不留到 dispose（审查建议 9）
      if (event.type === "removed") {
        stopWaiting();
        return;
      }
      if (event.query.state.fetchStatus !== "idle") return;
      stopWaiting();
      if (!disposed) invalidate();
    });
  };
  /** 防抖到期：不取消在路上的读（高频事件下取消会让重读一直落不了地）。 */
  const refetch = () => {
    clearTimer();
    if (disposed) return;
    if (queryClient.isFetching({ queryKey: key, exact: true }) > 0) waitForIdle();
    else invalidate();
  };
  /** 就绪帧：首读可能早于订阅、早于事件，先取消在路上的读再失效，确保真正重新请求（第 2 批 C2）。 */
  const refetchNow = () => {
    clearTimer();
    stopWaiting();
    void queryClient.cancelQueries({ queryKey: key, exact: true }).then(() => {
      if (!disposed) invalidate();
    });
  };
  const schedule = (reason: keyof typeof due, delay: number) => {
    const now = Date.now();
    if (reason === "run") {
      firstRunAt ??= now;
      due.run = Math.min(now + delay, firstRunAt + REFETCH_MAX_WAIT_MS);
    } else {
      due.doc = now + delay;
    }
    const at = Math.min(due.run ?? Infinity, due.doc ?? Infinity);
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(refetch, Math.max(0, at - now));
  };
  /** 已经让在途列表知道过的生成：重复到达（重连补发、整份重读后）不再触发。跟着处理器活，换画布换处理器。 */
  const announced = new Set<string>();
  let inFlightTimer: number | null = null;
  let inFlightPending = false;
  const inFlightKey = QUERY_KEYS.inFlightGenerations.key;
  const closeInFlightWindow = () => {
    inFlightTimer = null;
    if (!inFlightPending || disposed) return;
    inFlightPending = false;
    refetchInFlight();
  };
  /**
   * 重读在途列表（不取消在路上的读）并开一个 1 秒窗口。列表正在读时，这次失效会并进那次读；它可能在这个生成写库之前
   * 发出、读回仍为空，空列表又不轮询，火焰就整段不亮——记一笔，窗口末再补一次。
   */
  const refetchInFlight = () => {
    if (queryClient.isFetching({ queryKey: inFlightKey, exact: true }) > 0) inFlightPending = true;
    void queryClient.invalidateQueries({ queryKey: inFlightKey, exact: true }, { cancelRefetch: false });
    inFlightTimer = window.setTimeout(closeInFlightWindow, IN_FLIGHT_THROTTLE_MS);
  };
  /** 新生成进入在途：窗口外立即重读；窗口内只记一笔，窗口结束时补一次。 */
  const announceInFlight = (generationId: string) => {
    if (announced.has(generationId)) return;
    announced.add(generationId);
    if (inFlightTimer !== null) {
      inFlightPending = true;
      return;
    }
    refetchInFlight();
  };
  return {
    onTransient(type, payload) {
      if (disposed || (type !== "run" && type !== "node_run")) return;
      // 画布提交的生成不经过生成页的登记：交给模型那一刻让顶栏在途列表重读，火焰亮起、「查看」经节点运行跳回画布（D8）；
      // 结束由完成通知与在途列表自己的轮询跟上。运行全部时这类事件很多：只认「已提交」、同一生成只一次、1 秒内合并（C22）
      if (type === "node_run" && payload.status === "submitted" && typeof payload.generation_id === "string") {
        announceInFlight(payload.generation_id);
      }
      // run 事件只带 {run_id, status}：缓存里还没有这个运行（别的页签刚发起）时补不出目标节点，立即整份重读
      const known = queryClient.getQueryData<CanvasState>(key)?.active_run?.id;
      if (type === "run" && payload.run_id !== known) {
        rememberEndedRun(queryClient, type, payload);
        refetchNow();
        return;
      }
      patchRunEvent(queryClient, canvasId, type, payload);
      schedule("run", REFETCH_DEBOUNCE_MS);
    },
    onReady() {
      if (!disposed) refetchNow();
    },
    onDocConfirmed() {
      if (!disposed) schedule("doc", DOC_REFETCH_DEBOUNCE_MS);
    },
    activate() {
      disposed = false;
      stopWaiting(); // 停用期间若有残留的等待订阅，重新启用时清掉
    },
    dispose() {
      disposed = true;
      clearTimer();
      stopWaiting();
      if (inFlightTimer !== null) window.clearTimeout(inFlightTimer);
      inFlightTimer = null;
      inFlightPending = false;
    },
  };
}
