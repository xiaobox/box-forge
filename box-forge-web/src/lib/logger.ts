/**
 * 前端错误上报 wrapper。
 *
 * - reportError(error, context?)：POST /api/v1/logs/frontend
 * - installGlobalErrorHandlers()：挂 window.onerror + unhandledrejection
 * - 编译时 VITE_LOG_REPORTING_ENABLED=false 时全部 noop（dev 默认不发）
 * - 失败静默 console.warn，绝不抛或重试（防雪崩）
 * - context 里命中 SENSITIVE_KEYS 的字段在序列化时 [REDACTED]
 */

import { apiFetch } from "./api";

const ENDPOINT = "/api/v1/logs/frontend";

const SENSITIVE_KEYS = [
  "token",
  "access_token",
  "refresh_token",
  "jwt",
  "secret",
  "api_key",
  "password",
  "prompt",
];

function stringifyValue(v: unknown): string {
  let s: string;
  if (v === null || v === undefined) {
    s = String(v);
  } else if (typeof v === "object") {
    try {
      s = JSON.stringify(v);
    } catch {
      s = "[unserializable]";
    }
  } else {
    s = String(v);
  }
  // 后端 schema 单 context value 上限 500 字符；超长截断 + 「…」标记，避免 422 静默丢
  return s.length > 500 ? s.slice(0, 497) + "..." : s;
}

function redactContext(
  ctx: Record<string, unknown> | undefined,
): Record<string, string> | undefined {
  if (!ctx) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(ctx)) {
    const lower = k.toLowerCase();
    const hit = SENSITIVE_KEYS.some((s) => lower.includes(s));
    out[k] = hit ? "[REDACTED]" : stringifyValue(v);
  }
  return out;
}

function isEnabled(): boolean {
  return import.meta.env.VITE_LOG_REPORTING_ENABLED === "true";
}

export async function reportError(
  error: unknown,
  context?: Record<string, unknown>,
): Promise<void> {
  if (!isEnabled()) return;

  const err = error instanceof Error ? error : new Error(String(error));
  const payload = {
    level: "error" as const,
    message: err.message.slice(0, 2000),
    stack: err.stack?.slice(0, 8000),
    url: typeof window !== "undefined" ? window.location.href : undefined,
    user_agent:
      typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 500) : undefined,
    context: redactContext(context),
  };

  try {
    await apiFetch(ENDPOINT, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (e) {
    if (import.meta.env.DEV) {
      console.warn("reportError fetch failed", e);
    }
  }
}

export function installGlobalErrorHandlers(): () => void {
  const onError = (event: ErrorEvent) => {
    if (isBenignResizeObserverError(event)) return;
    void reportError(event.error ?? new Error(event.message), {
      type: "window.onerror",
    });
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    void reportError(reason instanceof Error ? reason : new Error(String(reason)), {
      type: "unhandledrejection",
    });
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

function isBenignResizeObserverError(event: ErrorEvent): boolean {
  const message =
    event.message || (event.error instanceof Error ? event.error.message : "");
  return (
    message === "ResizeObserver loop limit exceeded" ||
    message === "ResizeObserver loop completed with undelivered notifications."
  );
}
