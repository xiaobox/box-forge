import type { Media } from "../types";
import { REF_LIST_MAX, TEXT_ORDER_MAX, type ConnectionProblem } from "./connectionRules";
import { MEDIA_LABEL } from "./nodeRegistry";

export const REJECTION_MESSAGES: Record<string, string> = {
  bad_path: "这次改动没存上，已恢复原样",
  missing: "要改的内容已经不在了，可能在别的页面删掉了",
  exists: "这一项已经存在",
  conflict: "这一处刚被别处改过，已换成最新的",
  forbidden: "这次改动没有被接受，已恢复原样",
  type_locked: "节点类型不能更改，需要的话请新建一个节点",
  bad_node: "节点内容不完整，已恢复原样",
  bad_name: "节点名称需要 1–30 个字",
  bad_data: "节点内容不符合要求，已恢复原样",
  too_many_nodes: "这张画布的节点已经到上限了",
  node_has_edges: "先断开这个节点的连线再删除",
  asset_not_owned: "只能使用你自己的、未删除的素材",
  media_mismatch: "素材类型和节点对不上，请重新选择",
  media_locked: "上传节点只能换同类文件，换类型请新建一个上传节点",
  dropdown_empty_option: "选项不能为空",
  dropdown_duplicate_option: "这个选项已经有了",
  dropdown_selected_missing: "选中的选项已经不在了，请重新选择",
  edge_type_mismatch: "换成这类素材后，已有的连线接不上了，请先断开连线",
  bad_ref: "引用的素材不完整，已恢复原样",
  ref_not_connected: "引用的连线已经不在了",
  ref_duplicate: "同一条连线只能放在一个位置",
  slot_type_mismatch: "这个位置放不了这类素材",
  mode_slot_conflict: "当前输入模式用不上这个素材",
  bad_edge: "这条连线不完整，已恢复原样",
  self_loop: "节点不能连到自己",
  duplicate_edge: "这两个节点已经连过了",
  cycle: "这样连会绕回起点，画布只能从前往后流动",
  note_no_edges: "便签只用来写说明，不能连线",
  no_input: "这个节点不接收连线",
  not_accepted: "这个节点不接收这类内容",
  video_no_audio: "视频生成不接收音频",
  source_not_ready: "来源节点还没有素材，先选好素材再连线",
  video_t2v_no_image: "文生视频模式不接收图片，请切换输入模式或断开连线",
  video_mode_no_video: "只有「参考图」或「视频编辑」模式能接入视频，请切换模式或断开连线",
  edge_in_use: "这条连线还在被使用，先移除引用再断开",
  too_many_images: `最多接入 ${REF_LIST_MAX} 张图片，先移除一些再连`,
  video_slots_full: "这里的位置已经放满了，先移除一个再放",
  video_edit_no_image: "视频编辑模式不接收图片，请切换输入模式或断开连线",
};

export const REJECTED_FALLBACK = "有一处改动没存上，已恢复原样";

export function rejectionMessage(reason: string): string {
  return REJECTION_MESSAGES[reason] ?? REJECTED_FALLBACK;
}

/**
 * 连线被拦时指针旁的说明：能带节点名的带上节点名（spec §6.3「非法连接说明原因」）。
 * 视频模式几条只陈述事实并指向切换输入模式：拖线时还没有连线可断。
 */
export function connectionHint(
  problem: ConnectionProblem,
  ctx: { source: string; target: string; media?: Media | null; sourceUploading?: boolean },
): string {
  if (problem === "no_input") return `「${ctx.target}」不接收连线`;
  if (problem === "not_accepted" && ctx.media) return `「${ctx.target}」不接收${MEDIA_LABEL[ctx.media]}`;
  if (problem === "source_not_ready") {
    return ctx.sourceUploading ? `等「${ctx.source}」传完再连线` : `先给「${ctx.source}」选好素材再连线`;
  }
  if (problem === "video_t2v_no_image") return `「${ctx.target}」当前是文生视频，不接收图片——可以在它的设置里切换输入模式`;
  if (problem === "video_edit_no_image") return `「${ctx.target}」当前是视频编辑，不接收图片——可以在它的设置里切换输入模式`;
  if (problem === "video_mode_no_video") return `「${ctx.target}」当前模式不接收视频——可以在它的设置里切换输入模式`;
  if (problem === "video_slots_full") {
    return ctx.media === "video"
      ? `「${ctx.target}」已经有一段视频了，先移除它再接入`
      : `「${ctx.target}」的首帧 / 尾帧已经放满，先移除一张再接入——也可以在它的设置里切换输入模式`;
  }
  if (problem === "too_many_images") return `「${ctx.target}」最多接入 ${REF_LIST_MAX} 张图片，先移除一些再连`;
  if (problem === "too_many_texts") return `「${ctx.target}」最多接入 ${TEXT_ORDER_MAX} 段文本，先断开一些再连`;
  return rejectionMessage(problem);
}
