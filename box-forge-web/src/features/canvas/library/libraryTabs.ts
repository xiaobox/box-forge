import type { LibraryTab, Media } from "../types";

/** 作品选择弹窗的五个页签（差异第 5 条加「文本」）；数字人作品进画布按视频处理。empty：这个页签没有作品时说去哪儿做。 */
export const LIBRARY_TABS: ReadonlyArray<{ tab: LibraryTab; label: string; media: Media; empty: string }> = [
  { tab: "image", label: "图像", media: "image", empty: "在「图片生成」里做的图会出现在这里" },
  { tab: "video", label: "视频", media: "video", empty: "在「视频生成」里做的视频会出现在这里" },
  { tab: "digital_human", label: "数字人", media: "video", empty: "在「数字人」里做的口播视频会出现在这里" },
  { tab: "audio", label: "语音", media: "audio", empty: "在「语音生成」里做的语音会出现在这里" },
  { tab: "text", label: "文本", media: "text", empty: "画布里「文本生成」写出的文字会出现在这里" },
];

const FROM_KIND_LABEL: Readonly<Record<string, string>> = {
  text_to_image: "图片生成",
  text_to_video: "视频生成",
  image_to_video: "视频生成",
  digital_human: "数字人",
  text_to_speech: "语音生成",
  text_generation: "文本生成",
};

/** 资源库节点的来源说明：「来自 图片生成」；认不出的生成类型只说「来自 作品库」。 */
export function fromKindLabel(fromKind: string | null): string | null {
  if (!fromKind) return null;
  return `来自 ${FROM_KIND_LABEL[fromKind] ?? "作品库"}`;
}

/** 节点当前作品所在的页签（数字人作品按视频入画布，但在「数字人」页签里）。 */
export function libraryTabOf(media: Media | null, fromKind: string | null): LibraryTab | null {
  if (fromKind === "digital_human") return "digital_human";
  return media && LIBRARY_TABS.some((entry) => entry.tab === media) ? (media as LibraryTab) : null;
}
