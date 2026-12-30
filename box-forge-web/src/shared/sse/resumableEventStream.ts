import { apiFetchStream } from "../../lib/api";
import { DEFAULT_SSE_BACKOFF, readSseFrames, runReconnectLoop, type Backoff } from "./reconnect";

/**
 * 带序号的可续传 SSE 客户端（批量出片的流程运行 / 画布事件流）。
 *
 * 服务端每帧带 `id: <seq>`，重连时本函数自动带 `Last-Event-ID`，服务端先从库里补放
 * 再接实时流；这里再按序号去重一次，所以调用方拿到的事件严格递增、不重复。
 * 与 shared/notifications/sseClient.ts 的区别：那条是「最新即可」的通知流，不需要续传。
 *
 * 控制帧：不带 `id:` 的帧（`deleted` 资源已删除、`reload` 需整份重读：积压太多，或续传起点
 * 超过了服务端现有的序号），服务端发完
 * 随即结束流。收到完整的控制帧就结束订阅、不再重连，也不改动续传序号：`deleted` 回调
 * onGone，`reload` 回调 onReload（调用方重新拉快照后按新序号重新订阅）。
 * 就绪帧：不带 `id:` 的 `ready`（画布事件流每条连接在服务端订阅确认之后、补放之前发一帧），回调
 * onReady，不改续传序号、不结束订阅——不补放的状态（运行事件）以它为准整份重读；响应头早于订阅到达，
 * 不能以连接建立为准。其他无 id 帧交给 onTransient（画布运行事件），没传就忽略。
 * 流结束却没收到控制帧（网络断开、服务端重启）照常带 `Last-Event-ID` 重连。
 * 控制帧以 data 里的 `type` 为准；`event:` 行只作说明，两者由后端保证一致。万一不一致，
 * 按 data 的 type 处理（不是 deleted / reload / ready 就当运行事件交给 onTransient），流结束后照常重连，
 * 服务端会再发一次，自行恢复。
 */
export interface ResumableEvent {
  id: number;
  type: string;
  payload: Record<string, unknown>;
}

/** 一帧的归类：带 id 的数据帧交给调用方；不带 id 的控制帧按 type 分流（运行事件还要用到 payload）。 */
export type ParsedFrame =
  | { kind: "event"; event: ResumableEvent }
  | { kind: "control"; type: string; payload: Record<string, unknown> };

type ControlType = "deleted" | "reload";
/** 服务端订阅已确认（后端 sse_resume.READY_EVENT）。 */
const READY_TYPE = "ready";

interface Options {
  url: string;
  signal: AbortSignal;
  onEvent: (event: ResumableEvent) => void;
  /** 调用方已处理到的序号（例如画布快照的 seq），首连就带上。 */
  lastEventId?: number;
  /** 资源已不存在：连接时回的状态码算打不开（见 isGoneStatus），或流里收到 deleted 控制帧。停止订阅。 */
  onGone?: () => void;
  /** 连接时哪些状态码算资源打不开（回调 onGone）；默认只有 404。画布把 403（访问权限被收回）也算进去。 */
  isGoneStatus?: (status: number) => boolean;
  /** 流里收到 reload 控制帧：调用方重新拉整份快照后按新序号重新订阅。已停止订阅。 */
  onReload?: () => void;
  /** 不带 id、也不是 deleted / reload / ready 的帧（画布运行事件 run / node_run）：不补放、不改续传序号、不结束订阅。 */
  onTransient?: (type: string, payload: Record<string, unknown>) => void;
  /** 每条连接的就绪帧（首连与重连都有）：此后发出的运行事件都会送到，调用方据此重读不补放的那部分状态。 */
  onReady?: () => void;
  backoff?: Backoff;
}

export function classifyFrame(frame: string): ParsedFrame | null {
  let id: number | null = null;
  let data: string | null = null;
  for (const line of frame.split("\n")) {
    if (line.startsWith("id: ")) id = Number(line.slice(4));
    else if (line.startsWith("data: ")) data = line.slice(6);
  }
  if (data === null || (id !== null && !Number.isFinite(id))) return null;
  let body: unknown;
  try {
    body = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const { type, payload } = body as { type?: unknown; payload?: unknown };
  if (typeof type !== "string" || typeof payload !== "object" || payload === null) return null;
  if (id === null) return { kind: "control", type, payload: payload as Record<string, unknown> };
  return { kind: "event", event: { id, type, payload: payload as Record<string, unknown> } };
}

/** 只取数据帧；控制帧、心跳、坏帧返回 null。 */
export function parseFrame(frame: string): ResumableEvent | null {
  const parsed = classifyFrame(frame);
  return parsed?.kind === "event" ? parsed.event : null;
}

function asControlType(type: string): ControlType | null {
  return type === "deleted" || type === "reload" ? type : null;
}

function notFound(status: number): boolean {
  return status === 404;
}

export async function subscribeResumableStream(opts: Options): Promise<void> {
  const {
    url,
    signal,
    onEvent,
    onGone,
    onReload,
    onTransient,
    onReady,
    isGoneStatus = notFound,
    backoff = DEFAULT_SSE_BACKOFF,
  } = opts;
  let lastId = opts.lastEventId ?? 0;

  await runReconnectLoop(signal, backoff, async (resetBackoff) => {
    const headers: Record<string, string> = {};
    if (lastId > 0) headers["Last-Event-ID"] = String(lastId);
    // 每条连接一个取消口：外部取消时跟着断；收到控制帧时不等服务端结束流，自己断开
    const connection = new AbortController();
    const abortConnection = () => connection.abort();
    signal.addEventListener("abort", abortConnection, { once: true });
    try {
      const resp = await apiFetchStream(url, { signal: connection.signal, headers });
      if (isGoneStatus(resp.status)) {
        onGone?.();
        return "stop";
      }
      if (resp.status === 401 || resp.status === 403) return "stop";
      const received: { control: ControlType | null } = { control: null };
      if (resp.ok && resp.body) {
        await readSseFrames(resp.body, connection.signal, (raw) => {
          // 任意完整帧（含心跳）都说明连接健康：下次断线从最短等待重连
          resetBackoff();
          if (received.control !== null || raw.startsWith(":")) return;
          const parsed = classifyFrame(raw);
          if (parsed === null) return;
          if (parsed.kind === "control") {
            if (parsed.type === READY_TYPE) {
              onReady?.();
              return;
            }
            const control = asControlType(parsed.type);
            if (control === null) {
              onTransient?.(parsed.type, parsed.payload);
              return;
            }
            received.control = control;
            connection.abort();
            return;
          }
          const { event } = parsed;
          if (event.id <= lastId) return;
          lastId = event.id;
          onEvent(event);
        });
      }
      // 调用方在 onEvent 里同步中止了：同一数据块里随后的控制帧不再回调
      if (signal.aborted) return "stop";
      if (received.control === "deleted") {
        onGone?.();
        return "stop";
      }
      if (received.control === "reload") {
        onReload?.();
        return "stop";
      }
      return "reconnect";
    } finally {
      signal.removeEventListener("abort", abortConnection);
    }
  });
}
