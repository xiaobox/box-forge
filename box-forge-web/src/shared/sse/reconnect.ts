/**
 * 两条 SSE 客户端（通知流 shared/notifications/sseClient、可续传事件流 resumableEventStream）
 * 共用的骨架：按空行切帧，断线后指数退避重连。各自只管怎么连、怎么解析帧、什么时候算连上过。
 */

export type Backoff = { initialMs: number; maxMs: number; factor: number };

export const DEFAULT_SSE_BACKOFF: Backoff = { initialMs: 1000, maxMs: 30_000, factor: 2 };

/** connect 的结果：stop 不再重连（鉴权失败、资源没了）；reconnect 等一轮再连。 */
export type ConnectOutcome = "stop" | "reconnect";

/**
 * 反复连接直到 signal 取消或 connect 说 stop。connect 抛错（网络断了）按断线算；
 * 每轮之后按 backoff 等待，等待时间逐轮翻倍、封顶；connect 调 resetBackoff 表示这次连上过，
 * 下一轮回到最短等待。
 */
export async function runReconnectLoop(
  signal: AbortSignal,
  backoff: Backoff,
  connect: (resetBackoff: () => void) => Promise<ConnectOutcome>,
): Promise<void> {
  let delay = backoff.initialMs;
  const resetBackoff = () => {
    delay = backoff.initialMs;
  };
  while (!signal.aborted) {
    try {
      if ((await connect(resetBackoff)) === "stop") return;
    } catch {
      if (signal.aborted) return;
    }
    if (signal.aborted) return;
    await waitUnlessAborted(delay, signal);
    delay = Math.min(delay * backoff.factor, backoff.maxMs);
  }
}

/** 读一条 SSE 响应体，按空行切出完整帧逐个交给 onFrame（心跳注释帧也交，调用方自己跳过）。 */
export async function readSseFrames(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onFrame: (frame: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      onFrame(frame);
    }
  }
}

function waitUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
