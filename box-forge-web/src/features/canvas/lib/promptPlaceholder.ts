type PromptNodeType = "gen_text" | "gen_image" | "gen_video";

const PROMPT_PLACEHOLDER: Readonly<Record<PromptNodeType, string>> = {
  gen_text: "写下要让模型做什么，比如「按主播人设写三句口播」",
  gen_image: "描述想要的画面",
  gen_video: "描述画面与动作",
};
const VIDEO_PROMPT_PLACEHOLDER = "写下想从视频里看出什么，比如「拆出分镜、画面文字和旁白」";

/** 生成节点提示词输入框的占位语；文本生成节点接了视频时换成说视频的那句（spec 2026-10-12 §6.3）。 */
export function promptPlaceholder(type: PromptNodeType, hasVideo: boolean): string {
  return type === "gen_text" && hasVideo ? VIDEO_PROMPT_PLACEHOLDER : PROMPT_PLACEHOLDER[type];
}
