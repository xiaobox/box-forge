import { useAuthStore } from "../features/auth/store";

export type HealthResponse = {
  status: "ok";
  service: string;
};

export type AppVersionResponse = {
  version: string;
  service: string;
};

export type FrontendVersionResponse = {
  version: string;
  service: string;
};

export const CLIENT_APP_VERSION = import.meta.env.VITE_APP_VERSION || "dev";
export const FRONTEND_VERSION_MANIFEST_PATH = "/box-frontend-version.json";

function detailFromBody(body: unknown): string | null {
  if (typeof body !== "string") return null;
  try {
    const parsed = JSON.parse(body) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      "detail" in parsed &&
      typeof parsed.detail === "string"
    ) {
      return parsed.detail;
    }
  } catch {
    return null;
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(detailFromBody(body) ?? `api error: ${status}`);
    this.status = status;
    this.body = body;
  }
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { token, sessionVersion } = useAuthStore.getState();
  const headers = new Headers(init.headers);

  token && headers.set("Authorization", `Bearer ${token}`);
  !headers.has("X-Box-Client-Version") &&
    headers.set("X-Box-Client-Version", CLIENT_APP_VERSION);

  // 只有字符串 body（JSON.stringify 产物）才默认 JSON；FormData / Blob 必须留给浏览器
  // 自设 Content-Type（multipart 要带 boundary），否则上传类请求全部 400。
  if (typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const fetchInit: RequestInit = { ...init, headers };
  const res = await fetch(path, fetchInit);

  // 在途旧请求的 401 只能清理发送时的会话，不能登出之后登录的新账号。
  if (res.status === 401 && token && useAuthStore.getState().token === token &&
      useAuthStore.getState().sessionVersion === sessionVersion) {
    useAuthStore.getState().clear();
  }

  return res;
}

export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
  return (await res.json()) as T;
}

/** 同 apiJson 的鉴权 / 版本头 / 401 清理 / 非 2xx 抛 ApiError，但不解析 body、
 *  返回原始 Response——给 FormData 上传、二进制响应等调用方自己决定读 json()/blob()。 */
export async function apiRaw(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
  return res;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return apiJson<HealthResponse>("/health");
}

export async function fetchAppVersion(): Promise<AppVersionResponse> {
  return apiJson<AppVersionResponse>("/api/v1/meta/version");
}

export async function fetchPublishedFrontendVersion(): Promise<FrontendVersionResponse> {
  const cacheBust = Date.now().toString(36);
  const res = await fetch(`${FRONTEND_VERSION_MANIFEST_PATH}?t=${cacheBust}`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => null));
  }
  return (await res.json()) as FrontendVersionResponse;
}

/** 像 apiFetch 但调用方拿原始 Response，可消费 ReadableStream（用于 SSE）。 */
export async function apiFetchStream(path: string, init: RequestInit = {}): Promise<Response> {
  const { token, sessionVersion } = useAuthStore.getState();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  headers.set("Accept", "text/event-stream");
  const res = await fetch(path, { ...init, headers });

  // 在途旧请求的 401 只能清理发送时的会话，不能登出之后登录的新账号。
  if (res.status === 401 && token && useAuthStore.getState().token === token &&
      useAuthStore.getState().sessionVersion === sessionVersion) {
    useAuthStore.getState().clear();
  }

  return res;
}
