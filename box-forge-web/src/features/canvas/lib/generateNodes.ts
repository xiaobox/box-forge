import type { CanvasNode, CanvasNodeOf, VideoMode } from "../types";

export type GenerateNode =
  | CanvasNodeOf<"gen_text">
  | CanvasNodeOf<"gen_image">
  | CanvasNodeOf<"gen_video">
  | CanvasNodeOf<"gen_voice">;

export const MODE_LABEL: Record<VideoMode, string> = {
  t2v: "文生视频",
  first: "首帧",
  first_last: "首尾帧",
  reference: "参考图",
  edit: "视频编辑",
};

export function isGenerateNode(node: CanvasNode): node is GenerateNode {
  return (
    node.type === "gen_text" || node.type === "gen_image" || node.type === "gen_video" || node.type === "gen_voice"
  );
}

/** 生成节点选的模型：文本 / 语音按模型，图片 / 视频按模型系列（spec §3.2）。 */
export function modelOf(node: GenerateNode): string | null {
  return node.type === "gen_text" || node.type === "gen_voice" ? node.data.model_id : node.data.family_id;
}
