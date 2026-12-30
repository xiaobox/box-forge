import { apiFetchStream } from "../../lib/api";
import { DEFAULT_SSE_BACKOFF, readSseFrames, runReconnectLoop, type Backoff } from "../sse/reconnect";
import type { RawNotificationEvent } from "./types";

type Options = {
  url: string;
  onEvent: (event: RawNotificationEvent) => void;
  signal: AbortSignal;
  backoff?: Backoff;
};

/**
 * 订阅 user notifications SSE 流。
 *
 * - 任何流结束（正常 EOF / 5xx / 网络异常）都按指数退避重连
 * - signal.abort() 是唯一的停止信号
 * - SSE comment 行（以 ":" 开头）被忽略
 */
export async function subscribeNotificationStream(opts: Options): Promise<void> {
  const { url, onEvent, signal, backoff = DEFAULT_SSE_BACKOFF } = opts;

  await runReconnectLoop(signal, backoff, async (resetBackoff) => {
    const resp = await apiFetchStream(url, { signal });
    // 鉴权失败：token 已无效，重连无意义；apiFetchStream 已经 clear 登录态，
    // useEffect 会基于 token 变化触发 abort，这里直接退出避免污染日志。
    if (resp.status === 401 || resp.status === 403) return "stop";
    if (!resp.ok || !resp.body) return "reconnect";

    let receivedAny = false;
    await readSseFrames(resp.body, signal, (frame) => {
      // 任意完整帧（含 ":" 心跳 comment）都说明连接真实健康。只认 data 帧
      // 的话，安静期（只有 25s 心跳）断开的健康连接不会重置退避，重连
      // delay 一路滚到 maxMs 白等 30s。
      receivedAny = true;

      if (frame.startsWith(":")) return;

      const dataLine = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!dataLine) return;
      try {
        const parsed = JSON.parse(dataLine.slice(6)) as RawNotificationEvent;
        onEvent(parsed);
      } catch {
        // 忽略解析失败
      }
    });

    // 流正常读完才算连上过；读到一半断网（抛错）沿用原来的等待
    if (receivedAny) resetBackoff();
    return "reconnect";
  });
}
