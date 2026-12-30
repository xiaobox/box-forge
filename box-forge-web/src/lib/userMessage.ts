import { ApiError } from "./api";

/**
 * 把错误换成能给用户看的一句话。ApiError.message 已是后端 detail；没有 detail 时只剩
 * 「api error: 422」这类工程文案，用兜底。fetch 断网抛的 TypeError（Failed to fetch）同理。
 */
export function userMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message.startsWith("api error") ? fallback : error.message;
  }
  if (error instanceof TypeError) return fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
