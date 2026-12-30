import type { GenerationKind } from "../../../lib/types";

/** 缩略图兜底等处对作品的称呼，按生成种类。 */
export function kindThumbLabel(kind: GenerationKind): string {
  switch (kind) {
    case "text_to_image":
      return "图片";
    case "digital_human":
      return "数字人";
    case "text_to_speech":
      return "语音";
    case "text_generation":
      return "文本";
    default:
      return "视频";
  }
}
