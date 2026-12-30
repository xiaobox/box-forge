import type { NotificationKind } from "./types";

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  image: "图片生成",
  video: "视频生成",
  digital_human: "数字人",
  audio: "语音",
  text: "文本",
};

/** 通知正文「N {量词}已就绪」的量词——图片/视频/数字人历史上一律用「张」；
 *  语音与文本用「段」（连续的声音、成段的文字都不论「张」）。既有 kind 的文案不动。 */
export const NOTIFICATION_KIND_MEASURE_WORD: Record<NotificationKind, string> = {
  image: "张",
  video: "张",
  digital_human: "张",
  audio: "段",
  text: "段",
};

/** 成功通知标题。文本按产品文案「文本已生成」（text spec §5.4），其余沿用「{类别}已完成」。 */
export function notificationSuccessTitle(kind: NotificationKind): string {
  return kind === "text" ? "文本已生成" : `${NOTIFICATION_KIND_LABEL[kind]}已完成`;
}
