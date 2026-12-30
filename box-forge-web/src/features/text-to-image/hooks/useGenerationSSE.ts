import { useEffect, useRef, useState } from "react";
import { apiFetchStream } from "../../../lib/api";
import type { SSEEvent } from "../../../lib/types";

export function useGenerationSSE(generationId: string | null): {
  events: SSEEvent[];
  isConnected: boolean;
  error: string | null;
} {
  const [events, setEvents] = useState<SSEEvent[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!generationId) return;
    setEvents([]);
    setError(null);

    const ac = new AbortController();
    abortRef.current = ac;

    (async () => {
      try {
        const resp = await apiFetchStream(`/api/v1/sse/generations/${generationId}`, {
          signal: ac.signal,
        });
        if (!resp.ok || !resp.body) {
          setError(`SSE failed: ${resp.status}`);
          return;
        }
        setIsConnected(true);

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          // SSE 帧以 \n\n 分隔
          let sepIndex: number;
          while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
            const frame = buffer.slice(0, sepIndex);
            buffer = buffer.slice(sepIndex + 2);

            const dataLine = frame.split("\n").find((l) => l.startsWith("data: "));
            if (!dataLine) continue;
            try {
              const event = JSON.parse(dataLine.slice(6)) as SSEEvent;
              setEvents((prev) => [...prev, event]);
              if (event.type === "done") {
                ac.abort();
                return;
              }
            } catch {
              // 忽略解析失败的帧
            }
          }
        }
      } catch (e) {
        if (!ac.signal.aborted) {
          setError((e as Error).message);
        }
      } finally {
        setIsConnected(false);
      }
    })();

    return () => {
      ac.abort();
    };
  }, [generationId]);

  return { events, isConnected, error };
}
