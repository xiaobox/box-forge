import type { NodeTone } from "./nodeRegistry";

/** 节点类型图标芯片的配色：输入中性，图片 / 文本生成 ember，视频 / 语音生成 spark。 */
export const TONE_CHIP_CLASS: Record<NodeTone, string> = {
  neutral: "bg-surface-2 text-fg-muted",
  ember: "bg-ember-500/15 text-ember-text",
  spark: "bg-spark-500/15 text-spark-text",
};
