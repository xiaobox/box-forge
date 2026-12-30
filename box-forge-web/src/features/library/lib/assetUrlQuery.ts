import { ApiError } from "../../../lib/api";

/** 素材已删除（404）等 4xx 重试也不会好，直接显示不可用；其余错误照常重试一次。输入图片 / 输入视频共用。 */
export function retryUnlessClientError(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 1;
}
