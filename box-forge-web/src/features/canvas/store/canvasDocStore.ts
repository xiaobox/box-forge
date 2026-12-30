import { createStore, type StoreApi } from "zustand/vanilla";
import { ApiError } from "../../../lib/api";
import { userMessage } from "../../../lib/userMessage";
import type { ResumableEvent } from "../../../shared/sse/resumableEventStream";
import { applyCanvasOps } from "../lib/canvasOps";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";
import type {
  CanvasDoc,
  CanvasOp,
  CanvasOpsBody,
  CanvasOpsResult,
  CanvasSnapshot,
  CanvasWriteOrigin,
} from "../types";
import { REJECTED_FALLBACK, REJECTION_MESSAGES } from "../lib/rejectionMessages";

export { REJECTED_FALLBACK, REJECTION_MESSAGES };

/** saved 都存上了 / saving 正在存 / retrying 网络不稳、过几秒再存 / error 没存上，等人点「重试」。 */
export type SaveState = "saved" | "saving" | "retrying" | "error";

export interface HistoryEntry {
  /** 撤销按钮的提示：「撤销：改文案」。 */
  label: string;
  origin: CanvasWriteOrigin;
  ops: CanvasOp[];
  /** 逆操作，已按倒序排好，直接提交即撤销。 */
  inverse: CanvasOp[];
  /**
   * false = 只能撤销、撤销后不进重做栈（应用模版那一步，C50：重新加回的连线来源还没选素材，会被当成新连线拒掉）。缺省可重做。
   */
  redoable?: boolean;
  /**
   * 服务端代写的一笔（应用模版）落库的序号：手上的 seq 还没到它，就是内容还没进来（回声没到 / 整份重读还没带进来），
   * 这时撤销什么也落不下，这一步留在栈顶。
   */
  appliedSeq?: number;
}

export interface Pending {
  clientOpId: string;
  origin: CanvasWriteOrigin;
  ops: CanvasOp[];
  /** 服务端已经收下；等回声（或下一次整份重读）把它并进已确认的快照。 */
  acked: boolean;
  ackSeq: number;
}

export interface CommitOptions {
  label?: string;
  origin?: CanvasWriteOrigin;
  /** false = 不进撤销栈。 */
  history?: boolean;
}

export interface CanvasDocState {
  canvasId: string;
  /** 服务端确认到 seq 为止的快照。 */
  confirmed: CanvasSnapshot;
  seq: number;
  /** 还没并进 confirmed 的本地写入，按提交顺序。 */
  pending: Pending[];
  /** 页面看到的样子 = confirmed 上依次叠 pending。 */
  snapshot: CanvasSnapshot;
  save: SaveState;
  notice: string | null;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** 画布已不存在（别的页签 / 设备删了）：之后的改动、撤销、重做一律不再排队。 */
  gone: boolean;
  /** 乐观应用并排队提交；一条都落不下、或画布已不存在时返回 false、什么也不发。 */
  commit: (ops: CanvasOp[], options?: CommitOptions) => boolean;
  undo: () => void;
  redo: () => void;
  /** 画布事件流来的一帧（别人 / 别的页签 / 自己写入的回声）。 */
  receive: (event: ResumableEvent) => void;
  /** 整份重读回来的画布：比手上的新才换，还没被服务端收下的本地改动叠回去。 */
  adopt: (doc: CanvasDoc) => void;
  retrySave: () => void;
  dismissNotice: () => void;
  /** 事件流说画布已删除（或连接时 404）：与写入 / 整份重读回 404 同一条通道，页面只收到一次通知。 */
  notifyGone: () => void;
  /**
   * 事件流说积压太多、要整份重读：与跳号的整份重读同一套（已有一轮在读就并进去），
   * 这一轮结束（换进来 / 退避用完 / 画布已不存在）时兑现，调用方随后按新的 seq 重新订阅。
   */
  reload: () => Promise<void>;
  /**
   * 待提交的写入全部被服务端收下：true；等待期间有写入被拒（整笔或部分）、已收下的被整份重读退回、没存上（重试用完）
   * 或画布已不存在：false。运行前先等它（spec §5.4）。
   */
  whenSaved: () => Promise<boolean>;
  /**
   * 服务端代写的一笔（空白画布应用模版，写入者 system:template，第 4 批 spec §7.4 / C50）：当成已确认的写入并进来——正好是下一号
   * 就并进已确认快照，推送回声先到（序号不比手上新）就不重复应用，跳号就整份重读；然后压一条只能撤销的历史（逆操作按用户写入提交，
   * 不进重做），清空重做栈。只有发起应用的那个页签调用；其他页签照常经推送同步、不进撤销栈。画布已不存在时什么也不做。
   */
  adoptExternal: (write: { seq: number; ops: CanvasOp[]; label: string; inverse: CanvasOp[] }) => void;
}

export interface CanvasDocDeps {
  postOps: (canvasId: string, body: CanvasOpsBody, signal?: AbortSignal) => Promise<CanvasOpsResult>;
  fetchDoc: () => Promise<CanvasDoc>;
  newId?: () => string;
  /** 网络出错后第几次重试前等多久；用完就停在「没存上」。整份重读失败也按它重读。 */
  retryDelays?: readonly number[];
  schedule?: (run: () => void, ms: number) => void;
  /** 一次写入最多等多久；到点取消请求、按网络错误重试。 */
  requestTimeoutMs?: number;
  /** 画布打不开了（别处删了 / 访问权限被收回）：写入或整份重读回 404 / 403 时调用一次。 */
  onGone?: () => void;
}

export const SAVE_FAILED = "有改动没存上：检查网络后点「重试」";
/** 撤销 / 重做要放回的素材已不可用（删了或换了归属）：再按一次还是同样被拒，这一步移出栈。 */
export const UNDO_ASSET_GONE = "素材已不可用，这一步没法撤销";
export const REDO_ASSET_GONE = "素材已不可用，这一步没法重做";
/** reload 读回的画布比手上旧：页面按服务器上的版本退回去了，说一声。 */
export const ROLLED_BACK_TO_SERVER = "最近几处改动没有保存，已按服务器上的版本显示";
/** 应用模版那一步的内容还没到（回声没到 / 整份重读还没带进来）：这时撤销什么也落不下，这一步留在栈顶，说一声。 */
export const TEMPLATE_UNDO_NOT_READY = "模版内容还在载入，稍后再撤销";
export const POST_TIMEOUT_MS = 30_000;
const DEFAULT_RETRY_DELAYS = [1000, 2000, 4000] as const;
const HISTORY_LIMIT = 100;

/** 这一笔写入是为撤销栈里哪一步发的：做（commit）/ 撤销 / 重做。 */
type HistoryAction = "do" | "undo" | "redo";

interface HistoryLink {
  entry: HistoryEntry;
  action: HistoryAction;
  /**
   * 只给不进重做的一步（应用模版）用：撤销它时撤销栈剩下的深度。这一步撤销后两个栈里都没有它，撤销被拒时
   * 按「撤销栈还是这个深度、重做栈还空着」认定它仍在栈顶，放回去还能再按一次（同可重做的步骤被拒时回栈顶）。
   */
  undoDepth?: number;
}

const ASSET_GONE_NOTICE: Record<Exclude<HistoryAction, "do">, string> = {
  undo: UNDO_ASSET_GONE,
  redo: REDO_ASSET_GONE,
};

/**
 * 一笔写入的结局：accepted 全收下；rejected 被拒了至少一条（或整笔没收）；asset_gone 被拒的里面
 * 有「素材已不可用」；unknown 回声先到、只知道少了几条，原因等迟到的回应。
 */
type Outcome = "accepted" | "rejected" | "asset_gone" | "unknown";

function outcomeOf(result: CanvasOpsResult): Outcome {
  if (result.rejected.some((r) => r.reason === "asset_not_owned")) return "asset_gone";
  return result.rejected.length > 0 || result.applied.length === 0 ? "rejected" : "accepted";
}

interface InFlightRequest {
  clientOpId: string;
  controller: AbortController;
}

/** 这几个字段要一起改、一起落进 store（撤销栈的修正会连带取消排队的写入）。 */
interface Draft {
  pending: Pending[];
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
}

function rebuild(confirmed: CanvasSnapshot, pending: readonly Pending[]): CanvasSnapshot {
  return pending.reduce((snap, entry) => applyCanvasOps(snap, entry.ops).snapshot, confirmed);
}

function firstUnacked(pending: readonly Pending[]): Pending | undefined {
  return pending.find((entry) => !entry.acked);
}

/** 4xx（除了请求超时 / 限流）重试也没用：这次改动直接放弃、恢复原样。 */
function isPermanent(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
}

function permanentNotice(error: unknown): string {
  const detail = userMessage(error, "");
  return detail ? `这次改动没存上：${detail}` : REJECTED_FALLBACK;
}

/** 事件帧里的 ops 要先验过形状再应用：坏帧一律按「帧坏了」整份重读，不硬套、不抛错。 */
function parseOps(value: unknown): CanvasOp[] | null {
  if (!Array.isArray(value)) return null;
  const valid = value.every((item: unknown) => {
    if (typeof item !== "object" || item === null) return false;
    const { op, path } = item as { op?: unknown; path?: unknown };
    return (
      (op === "add" || op === "set" || op === "del") &&
      Array.isArray(path) &&
      path.every((key: unknown) => typeof key === "string" || typeof key === "number")
    );
  });
  return valid ? (value as CanvasOp[]) : null;
}

function withoutEntry(stack: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return stack.filter((item) => item !== entry);
}

function pushLimited(stack: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return [...stack, entry].slice(-HISTORY_LIMIT);
}

/**
 * 画布文档 store（接口约定 §4.3 / §9.6；自 growth 分支搬来，
 * 逻辑不变）：乐观应用、顺序提交、被拒回滚、回声去重、断线整份重读、撤销 / 重做。
 *
 * - 「已确认快照 confirmed + 待确认写入 pending」分开存，页面看到的 snapshot 永远是
 *   「confirmed 依次叠 pending」。别人的写入到了先落进 confirmed 再把自己的叠回去——
 *   与服务端「按 seq 顺序 LWW」得到同一个结果。被拒的 op 靠重算自然消失，从不在一批
 *   中间套逆操作回滚（逆操作是对着那一条落下前的样子算的，夹在中间套会套错）。
 * - 按顺序一笔一笔发，同一时间只盯队首这一笔（inFlight）：它有了回应、被回声确认、或超时
 *   取消，才发下一条。被回声先确认的那一笔回应可能还没到，下一条这时已经发出，路上会同时
 *   有两笔——迟到的那个回应不再动状态，只补被拒原因（见下）。回应的 seq 正好是手上 seq + 1
 *   时直接并进 confirmed；否则（中间夹着没收到的别人写入）标 acked，等事件流按顺序送来
 *   回声。回声按 client_op_id 认出自己的，不重复应用。
 * - 网络错误用同一个 client_op_id 按 1 / 2 / 4 秒重试（后端按它去重，不会写两次）；
 *   一次写入 30 秒不回也按网络错误算（取消那次请求再重发）；在路上那一笔的回声先到，
 *   就当它已存上、不等回应接着发下一条，迟到的回应只补被拒的原因。
 *   等重试期间新改动只排队、不插队；用完停在「没存上」，点重试或再改一处就接着发。
 *   4xx（除 408 / 429）直接放弃这次改动、恢复原样并说原因。
 * - 事件流跳号或帧坏了：整份重读后 adopt，还没被收下的本地改动叠回去；重读期间（以及
 *   重读失败、等着按退避再读期间）到的事件先攒着，换进来之后按顺序补上。
 * - 撤销 = 把逆操作作为一次新写入提交（D-8）；重做再提交原操作；新改动清空重做栈；
 *   最多记 100 步。撤销栈只记完整落地的一步：本地没全落下的不记；服务端拒了其中任何
 *   一条（或整笔 4xx）就把这一步从栈里拿掉，排在它后面、专为它发的撤销 / 重做一并取消
 *   ——否则撤销会把逆操作里那条没落地的写上去，盖掉别处的改动。撤销（或重做）那一笔
 *   被拒时，这一步回到原来那个栈顶，还能再按一次；只有要放回的素材已不可用（删了或换了
 *   归属）时例外：再按也是同样被拒，这一步移出栈并说明。
 * - 画布打不开了（别处删了 / 访问权限被收回；growth 没有这个场景）：写入或整份重读回 404 / 403、
 *   事件流说已删除，三条走同一个入口，页面只收到一次通知（由页面说明并回首页）；之后的改动不再排队，
 *   已排队的停发但留在队里（说明页出来前界面不闪回），不再重试、不再重读。
 * - 事件流要求整份重读（reload：积压太多，或续传起点超过了服务端现有的序号）：走跳号的那一套
 *   整份重读，调用方等这一轮结束再按新 seq 订阅；这一轮读回的画布以服务端为准，比手上旧也换进来。
 */
export function createCanvasDocStore(doc: CanvasDoc, deps: CanvasDocDeps): StoreApi<CanvasDocState> {
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const delays = deps.retryDelays ?? DEFAULT_RETRY_DELAYS;
  const schedule = deps.schedule ?? ((run: () => void, ms: number) => void window.setTimeout(run, ms));
  const timeoutMs = deps.requestTimeoutMs ?? POST_TIMEOUT_MS;

  /** 正在路上的那一笔；超时或被回声确认后换成 null，它迟到的回应就不再动状态。 */
  let inFlight: InFlightRequest | null = null;
  /** 队首这一笔连续网络失败了几次。 */
  let failures = 0;
  /** 定时重试已排上：到点前不发（新改动也只排队）。 */
  let waitingRetry = false;
  /** 重试用完，等人点「重试」或再改一处。 */
  let gaveUp = false;
  /** 写入被服务端拒掉或已收下又被整份重读退回的次数（只增不减）：whenSaved 据此判断等待期间有没有没存上的。 */
  let rejections = 0;
  /** 作废已排上的定时重试：每排一次、每次换队首都换一个号。 */
  let retryToken = 0;
  /** 整份重读正在读。 */
  let resyncing = false;
  /** 上一次重读失败，已排上按退避再读。 */
  let resyncRetryPending = false;
  let resyncFailures = 0;
  /** 这一轮重读（含等着再读）期间到的事件，读回来换进去之后按顺序补上。 */
  let missed: ResumableEvent[] = [];
  /** 这一轮整份重读（含失败后按退避再读）结束时兑现；没有进行中的一轮时为 null。 */
  let round: { done: Promise<void>; finish: () => void } | null = null;
  /** 这一轮是事件流要求的（reload）：读回来的画布以服务端为准，比手上旧也换进来。 */
  let reloadRequested = false;
  const links = new Map<string, HistoryLink>();
  /** 回声先到、按「被拒」放回栈的撤销 / 重做：等迟到的回应说出原因（素材已不可用就移出栈）。 */
  const awaitingReason = new Map<string, HistoryLink>();
  // 新分支确认前先隐藏旧重做历史：所有新写入都没落地才恢复，任一笔落地就永久作废。
  let redoBranch: { stack: HistoryEntry[]; pending: Set<string> } | null = null;

  return createStore<CanvasDocState>()((set, get, api) => {
    /** 画布已不存在：停发但不清空队列（说明页出来前界面不闪回）；已排上的定时重试作废。 */
    function enterGone() {
      if (get().gone) return;
      set({ gone: true });
      resetRetry();
      deps.onGone?.();
    }

    function markGone(error: unknown): boolean {
      if (!isCanvasUnavailable(error)) return false;
      enterGone();
      return true;
    }

    function startRound(): Promise<void> {
      if (!round) {
        let finish!: () => void;
        const done = new Promise<void>((resolve) => {
          finish = resolve;
        });
        round = { done, finish };
      }
      return round.done;
    }

    function endRound() {
      const current = round;
      round = null;
      reloadRequested = false;
      current?.finish();
    }

    /**
     * 事件流要求整份重读、读回的画布却比手上的旧（续传起点超过了服务端现有的序号，如库被回退）：
     * 以服务端为准换进来，不然下次订阅还带着更大的序号、一直收到 reload。已收下的写入要么已在
     * 这份画布里、要么服务端已经没有了，都不再留；还没发出去的照常叠在上面接着发。
     * 有已收下的写入服务端已经没有了（ackSeq 比读回的 seq 大）就说一声，页面上那几处退回去了。
     * 撤销栈不裁剪：栈里指向已丢写入的步骤，按下撤销时按并发编辑那套处理（逆操作落不下就什么也
     * 不发、不进重做栈；服务端拒了就出栈并说原因）。
     */
    function replaceWithOlder(next: CanvasDoc) {
      const state = get();
      const lost = state.pending.some((p) => p.acked && p.ackSeq > next.seq);
      // 已收下的改动被退回：等着保存的（whenSaved）不能当作都存上了
      if (lost) rejections += 1;
      const pending = state.pending.filter((p) => !p.acked);
      update({
        confirmed: next.snapshot,
        seq: next.seq,
        pending,
        snapshot: rebuild(next.snapshot, pending),
        ...(lost ? { notice: ROLLED_BACK_TO_SERVER } : {}),
      });
    }

    function saveFor(pending: readonly Pending[]): SaveState {
      if (!firstUnacked(pending)) return "saved";
      if (gaveUp) return "error";
      return failures > 0 ? "retrying" : "saving";
    }

    /** 所有状态改动都走这里：save 由待确认写入与重试状态推出来，「没存上」的提示在都存上后自己消掉。 */
    function update(partial: Partial<CanvasDocState> = {}) {
      const pending = partial.pending ?? get().pending;
      const save = saveFor(pending);
      const notice = partial.notice !== undefined ? partial.notice : get().notice;
      set({ ...partial, save, notice: save === "saved" && notice === SAVE_FAILED ? null : notice });
    }

    /** 队首换了（被回声确认 / 取消 / 放弃）：旧队首的重试次数与已排上的定时重试一并作废。 */
    function resetRetry() {
      failures = 0;
      gaveUp = false;
      waitingRetry = false;
      retryToken += 1;
    }

    /**
     * 一笔写入的结果定下来了：按这一笔是为撤销栈里哪一步发的，修正撤销 / 重做栈，并取消排在后面、
     * 专为这一步发的写入。撤销 / 重做因素材已不可用被拒时返回要显示的说明（其余情况 null）。
     */
    function settleHistory(clientOpId: string, outcome: Outcome, draft: Draft, hasAppliedOps = outcome === "accepted"): string | null {
      if (redoBranch?.pending.delete(clientOpId)) {
        if (hasAppliedOps) redoBranch = null;
        else if (redoBranch.pending.size === 0) {
          draft.redoStack = redoBranch.stack;
          redoBranch = null;
        }
      }
      const link = links.get(clientOpId);
      if (!link) return null;
      // 旧栈也可能来自尚未确认的撤销；那一步被拒后不能恢复这份历史。
      if (outcome !== "accepted" && redoBranch?.stack.includes(link.entry)) redoBranch = null;
      links.delete(clientOpId);
      if (outcome === "accepted") return null;
      const { entry, action } = link;
      draft.pending = draft.pending.filter((p) => {
        const other = links.get(p.clientOpId);
        if (p.acked || other?.entry !== entry) return true;
        links.delete(p.clientOpId);
        return false;
      });
      const onTop =
        draft.undoStack.at(-1) === entry ||
        draft.redoStack.at(-1) === entry ||
        (link.undoDepth !== undefined && draft.undoStack.length === link.undoDepth && draft.redoStack.length === 0);
      draft.undoStack = withoutEntry(draft.undoStack, entry);
      draft.redoStack = withoutEntry(draft.redoStack, entry);
      if (action === "do") return null;
      // 要放回的素材已不可用：再按一次还是同样被拒，这一步不再放回
      if (outcome === "asset_gone") return ASSET_GONE_NOTICE[action];
      // 撤销被拒 = 这一步还在，回撤销栈顶；重做被拒 = 这一步还撤着，回重做栈顶。
      // 不在栈顶说明之后又有了新的改动 / 撤销，放回去顺序会乱，就不放了。
      if (onTop && action === "undo") draft.undoStack = pushLimited(draft.undoStack, entry);
      if (onTop && action === "redo") draft.redoStack = pushLimited(draft.redoStack, entry);
      if (outcome === "unknown") awaitingReason.set(clientOpId, link);
      return null;
    }

    function draftOf(pending: Pending[]): Draft {
      const { undoStack, redoStack } = get();
      return { pending, undoStack, redoStack };
    }

    function onResult(clientOpId: string, result: CanvasOpsResult) {
      const state = get();
      const reason = result.rejected[0]?.reason;
      const notice = reason ? (REJECTION_MESSAGES[reason] ?? REJECTED_FALLBACK) : state.notice;
      const entry = state.pending.find((p) => p.clientOpId === clientOpId);
      let { confirmed, seq } = state;
      let pending = state.pending;
      if (entry) {
        if (result.applied.length === 0 || result.seq <= seq) {
          // 整笔没收（seq 没动），或者这一笔已经在手上的快照里（回声 / 整份重读先到）
          pending = pending.filter((p) => p !== entry);
        } else if (result.seq === seq + 1) {
          // 中间没有别人的写入：直接并进，回声到了按序号忽略
          confirmed = applyCanvasOps(confirmed, result.applied).snapshot;
          seq = result.seq;
          pending = pending.filter((p) => p !== entry);
        } else {
          // 中间还有没收到的写入：等事件流按顺序送来；被拒的那几条先从本地拿掉
          pending = pending.map((p) => (p === entry ? { ...p, ops: result.applied, acked: true, ackSeq: result.seq } : p));
        }
      }
      // 在路上的永远是队首：它有了结果，队首的重试计数就作废
      resetRetry();
      const draft = draftOf(pending);
      const outcome = outcomeOf(result);
      if (outcome !== "accepted") rejections += 1;
      const historyNotice = settleHistory(clientOpId, outcome, draft, result.applied.length > 0);
      update({ ...draft, confirmed, seq, snapshot: rebuild(confirmed, draft.pending), notice: historyNotice ?? notice });
      pump();
    }

    /**
     * 回声已经确认、队列已经往下走之后才到的回应：状态不再动，只补上被拒的具体原因；
     * 回声先到时按「被拒」放回栈的撤销 / 重做，原因是素材已不可用的，这时移出栈。
     */
    function onLateResult(clientOpId: string, result: CanvasOpsResult) {
      const link = awaitingReason.get(clientOpId);
      awaitingReason.delete(clientOpId);
      const reason = result.rejected[0]?.reason;
      if (!reason || get().pending.some((p) => p.clientOpId === clientOpId)) return;
      if (link && link.action !== "do" && outcomeOf(result) === "asset_gone") {
        const { undoStack, redoStack } = get();
        update({
          undoStack: withoutEntry(undoStack, link.entry),
          redoStack: withoutEntry(redoStack, link.entry),
          notice: ASSET_GONE_NOTICE[link.action],
        });
        return;
      }
      update({ notice: REJECTION_MESSAGES[reason] ?? REJECTED_FALLBACK });
    }

    function onFailure(clientOpId: string, error: unknown) {
      const state = get();
      const entry = state.pending.find((p) => p.clientOpId === clientOpId);
      if (!entry) {
        // 这一笔已经不在队里（被回声确认的会先放开队首，正常走不到这里）：接着发下一条
        resetRetry();
        update();
        pump();
        return;
      }
      if (isPermanent(error)) {
        rejections += 1;
        markGone(error);
        resetRetry();
        const draft = draftOf(state.pending.filter((p) => p !== entry));
        settleHistory(clientOpId, "rejected", draft);
        update({ ...draft, snapshot: rebuild(state.confirmed, draft.pending), notice: permanentNotice(error) });
        pump();
        return;
      }
      if (failures < delays.length) {
        const delay = delays[failures];
        failures += 1;
        waitingRetry = true;
        const token = (retryToken += 1);
        update();
        schedule(() => {
          if (token !== retryToken) return;
          waitingRetry = false;
          pump();
        }, delay);
        return;
      }
      failures = 0;
      gaveUp = true;
      update({ notice: SAVE_FAILED });
    }

    function pump() {
      if (get().gone || inFlight !== null || waitingRetry) return;
      const next = firstUnacked(get().pending);
      if (!next) {
        update();
        return;
      }
      gaveUp = false;
      const request: InFlightRequest = { clientOpId: next.clientOpId, controller: new AbortController() };
      inFlight = request;
      update();
      const body: CanvasOpsBody = {
        base_seq: get().seq,
        client_op_id: next.clientOpId,
        origin: next.origin,
        ops: next.ops,
      };
      // 挂住的请求不能一直占着队首：到点取消、按网络错误走重试（同一个编号重发，服务端去重）
      const timer = setTimeout(() => {
        request.controller.abort();
        if (inFlight !== request) return;
        inFlight = null;
        onFailure(request.clientOpId, new TypeError("canvas ops request timed out"));
      }, timeoutMs);
      let response: Promise<CanvasOpsResult>;
      try {
        response = deps.postOps(get().canvasId, body, request.controller.signal);
      } catch (error) {
        response = Promise.reject(error);
      }
      response.then(
        (result) => {
          clearTimeout(timer);
          if (inFlight !== request) {
            onLateResult(request.clientOpId, result);
            return;
          }
          inFlight = null;
          onResult(request.clientOpId, result);
        },
        (error: unknown) => {
          clearTimeout(timer);
          if (inFlight !== request) {
            // 回声已经确认过它，迟到的回应也不会来了：不必再等原因
            awaitingReason.delete(request.clientOpId);
            return;
          }
          inFlight = null;
          onFailure(request.clientOpId, error);
        },
      );
    }

    async function resync() {
      if (resyncing) return;
      if (get().gone) {
        missed = [];
        endRound();
        return;
      }
      resyncing = true;
      void startRound();
      let next: CanvasDoc | null;
      try {
        next = await deps.fetchDoc();
      } catch (error) {
        if (markGone(error)) {
          resyncing = false;
          missed = [];
          endRound();
          return;
        }
        next = null;
      }
      resyncing = false;
      if (next === null) {
        if (resyncFailures < delays.length) {
          const delay = delays[resyncFailures];
          resyncFailures += 1;
          resyncRetryPending = true;
          schedule(() => {
            resyncRetryPending = false;
            void resync();
          }, delay);
        } else {
          // 这一轮放弃：攒的事件不用留，下一帧会开新一轮，那次读回来的画布一定包含它们
          missed = [];
          endRound();
        }
        return;
      }
      resyncFailures = 0;
      const backlog = missed;
      missed = [];
      const state = get();
      if (reloadRequested && next.id === state.canvasId && next.seq < state.seq) replaceWithOlder(next);
      else state.adopt(next);
      // 这一轮到此结束；补上攒的事件时再跳号，就是新的一轮
      endRound();
      for (const event of backlog) get().receive(event);
    }

    /** 本地先叠上；一条都落不下返回 null。调用方记好撤销栈后再 pump。 */
    function stage(ops: CanvasOp[], origin: CanvasWriteOrigin) {
      const state = get();
      const result = applyCanvasOps(state.snapshot, ops);
      const appliedOps = ops.filter((_, i) => result.applied[i]);
      if (appliedOps.length === 0) return null;
      const entry: Pending = { clientOpId: newId(), origin, ops: appliedOps, acked: false, ackSeq: 0 };
      set({ pending: [...state.pending, entry], snapshot: result.snapshot });
      return {
        clientOpId: entry.clientOpId,
        appliedOps,
        complete: result.applied.every(Boolean),
        inverse: result.inverse.filter((op): op is CanvasOp => op !== null).reverse(),
      };
    }

    return {
      canvasId: doc.id,
      confirmed: doc.snapshot,
      seq: doc.seq,
      pending: [],
      snapshot: doc.snapshot,
      save: "saved",
      notice: null,
      undoStack: [],
      redoStack: [],
      gone: false,

      commit(ops, options = {}) {
        if (get().gone) return false;
        const origin = options.origin ?? "user";
        const staged = stage(ops, origin);
        if (!staged) return false;
        if (!redoBranch && get().redoStack.length > 0) redoBranch = { stack: get().redoStack, pending: new Set() };
        redoBranch?.pending.add(staged.clientOpId);
        let undoStack = get().undoStack;
        if (options.history !== false && staged.complete) {
          const entry: HistoryEntry = {
            label: options.label ?? "改动",
            origin,
            ops: staged.appliedOps,
            inverse: staged.inverse,
          };
          links.set(staged.clientOpId, { entry, action: "do" });
          undoStack = pushLimited(undoStack, entry);
        }
        update({ undoStack, redoStack: [] });
        pump();
        return true;
      },

      undo() {
        if (get().gone) return;
        const entry = get().undoStack.at(-1);
        if (!entry) return;
        const staged = stage(entry.inverse, entry.origin);
        // 应用模版那一步的内容还没到（手上的序号还没到它落库的那一号：等回声或整份重读带进来）：逆操作一条也落不下，
        // 不能把这一步就此拿掉——内容到了还要能撤销
        if (!staged && entry.appliedSeq !== undefined && get().seq < entry.appliedSeq) {
          update({ notice: TEMPLATE_UNDO_NOT_READY });
          return;
        }
        if (staged) redoBranch = null;
        const undoStack = get().undoStack.slice(0, -1);
        let redoStack = get().redoStack;
        if (staged?.complete) {
          if (entry.redoable === false) {
            // 应用模版那一步：撤销后不进重做（C50）；记下撤销栈深度，被拒时据此放回栈顶
            links.set(staged.clientOpId, { entry, action: "undo", undoDepth: undoStack.length });
          } else {
            links.set(staged.clientOpId, { entry, action: "undo" });
            redoStack = pushLimited(redoStack, entry);
          }
        }
        update({ undoStack, redoStack });
        pump();
      },

      redo() {
        if (get().gone) return;
        const entry = get().redoStack.at(-1);
        if (!entry) return;
        const staged = stage(entry.ops, entry.origin);
        if (staged) redoBranch = null;
        const redoStack = get().redoStack.slice(0, -1);
        let undoStack = get().undoStack;
        if (staged?.complete) {
          links.set(staged.clientOpId, { entry, action: "redo" });
          undoStack = pushLimited(undoStack, entry);
        }
        update({ undoStack, redoStack });
        pump();
      },

      receive(event) {
        if (event.type !== "ops") return;
        if (resyncing || resyncRetryPending) {
          missed.push(event);
          return;
        }
        const state = get();
        if (event.id <= state.seq) return;
        const ops = parseOps(event.payload.ops);
        if (event.id !== state.seq + 1 || ops === null) {
          // 新一轮跳号（上一轮已经读到或放弃）：重读的退避从头算
          resyncFailures = 0;
          void resync();
          return;
        }
        const confirmed = applyCanvasOps(state.confirmed, ops).snapshot;
        const clientOpId = event.payload.client_op_id;
        const own = state.pending.find((p) => p.clientOpId === clientOpId);
        const draft = draftOf(own ? state.pending.filter((p) => p !== own) : state.pending);
        const wasHead = own !== undefined && own === firstUnacked(state.pending);
        // 回声比回应先到：服务端只回放落下的那几条，比发出去的少就是有被拒的
        const partlyRejected = own !== undefined && !own.acked && ops.length < own.ops.length;
        if (partlyRejected) rejections += 1;
        if (own && !own.acked) settleHistory(own.clientOpId, partlyRejected ? "unknown" : "accepted", draft, ops.length > 0);
        if (wasHead) {
          resetRetry();
          // 回声就是它已经存上的证据：不等回应，放开队首让下一条接着发
          if (inFlight?.clientOpId === own.clientOpId) inFlight = null;
        }
        update({
          ...draft,
          confirmed,
          seq: event.id,
          snapshot: rebuild(confirmed, draft.pending),
          // 迟到的回应还会补上具体原因
          ...(partlyRejected ? { notice: REJECTED_FALLBACK } : {}),
        });
        if (wasHead) pump();
      },

      adopt(next) {
        const state = get();
        if (next.id !== state.canvasId || next.seq <= state.seq) return;
        const pending = state.pending.filter((p) => !(p.acked && p.ackSeq <= next.seq));
        update({ confirmed: next.snapshot, seq: next.seq, pending, snapshot: rebuild(next.snapshot, pending) });
      },

      retrySave() {
        resetRetry();
        update({ notice: null });
        pump();
      },

      dismissNotice() {
        set({ notice: null });
      },

      whenSaved() {
        const before = rejections;
        // 被拒时本地快照已经回到服务端的内容、并给出了说明：返回 false，不在被拒的内容上发起运行
        const settled = (s: CanvasDocState): boolean | null =>
          s.gone ? false : s.save === "error" ? false : s.save === "saved" ? rejections === before : null;
        const now = settled(get());
        if (now !== null) return Promise.resolve(now);
        return new Promise<boolean>((resolve) => {
          const unsubscribe = api.subscribe((state) => {
            const result = settled(state);
            if (result === null) return;
            unsubscribe();
            resolve(result);
          });
        });
      },

      notifyGone() {
        enterGone();
      },

      reload() {
        if (get().gone) return Promise.resolve();
        reloadRequested = true;
        // 跳号的重读正在读、或等着按退避再读：并进这一轮，不另起一次
        if (round) return round.done;
        resyncFailures = 0;
        const done = startRound();
        void resync();
        return done;
      },

      adoptExternal({ seq, ops, label, inverse }) {
        const state = get();
        if (state.gone) return;
        redoBranch = null;
        let { confirmed } = state;
        let current = state.seq;
        if (seq === current + 1 && !resyncing && !resyncRetryPending) {
          confirmed = applyCanvasOps(confirmed, ops).snapshot;
          current = seq;
        } else if (seq > current + 1 && !resyncing && !resyncRetryPending) {
          // 中间夹着没收到的写入：整份重读（读回来的画布一定包含这一笔）
          resyncFailures = 0;
          void resync();
        }
        const entry: HistoryEntry = { label, origin: "user", ops: [], inverse, redoable: false, appliedSeq: seq };
        update({
          confirmed,
          seq: current,
          snapshot: rebuild(confirmed, state.pending),
          undoStack: pushLimited(state.undoStack, entry),
          redoStack: [],
        });
      },
    };
  });
}
