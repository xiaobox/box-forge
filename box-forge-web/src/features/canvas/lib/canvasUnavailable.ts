import { ApiError } from "../../../lib/api";

/**
 * 画布「打不开」：已删除（404），或你暂时没有访问权限（403：所在团队的画布试点关了；
 * 不是归属人的服务端一律回 404）。两种都是重试没用、这张画布用不了，所以读画布、写入、
 * 改名 / 换项目、事件流连接四处用同一口径，页面换成同一张说明页。
 */
export function isCanvasUnavailableStatus(status: number): boolean {
  return status === 404 || status === 403;
}

export function isCanvasUnavailable(error: unknown): boolean {
  return error instanceof ApiError && isCanvasUnavailableStatus(error.status);
}

/** 服务端「画布找不到」那句（app/api/v1/canvases.py CANVAS_NOT_FOUND）：画布下的接口 404 也可能是别的东西没了（如模版已删），靠它区分。 */
export const CANVAS_NOT_FOUND_DETAIL = "找不到这张画布，可能已经删除了";

/**
 * 画布下、还牵涉别的资源的接口（如应用模版）回来的错误是不是「这张画布打不开了」：403 一律是画布准入；
 * 404 只认画布那句（模版已删同样回 404，不能当成画布没了）。
 */
export function isCanvasGoneError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 403 || (error.status === 404 && error.message === CANVAS_NOT_FOUND_DETAIL);
}
