import {
  AudioLines,
  Clapperboard,
  ImagePlus,
  LibraryBig,
  ListChecks,
  PenLine,
  StickyNote,
  Type,
  Upload,
  type LucideIcon,
} from "lucide-react";
import type { CanvasNode, CanvasNodeOf, Media, NodeDataMap, NodeType } from "../types";

export type NodeGroup = "input" | "generate" | "note";
export type NodeTone = "neutral" | "ember" | "spark";

export interface NodeSpec {
  type: NodeType;
  /** 界面名（spec §3.2 / 差异第 1、2 条）。 */
  label: string;
  /** 工具栏悬停说明。 */
  hint: string;
  group: NodeGroup;
  tone: NodeTone;
  icon: LucideIcon;
  /** 卡片宽度（画布坐标），与后端 app/canvas/doc.py CARD_SIZE 一致。 */
  width: number;
  /** 可接收的上游媒体（连线规则的唯一真源，connectionRules.ACCEPTS 引用它）；与后端 rules.py ACCEPTS 一致。 */
  accepts: readonly Media[];
}

export const NODE_SPECS: Record<NodeType, NodeSpec> = {
  upload: { type: "upload", label: "上传", hint: "从本机选一张图、一段视频或音频", group: "input", tone: "neutral", icon: Upload, width: 248, accepts: [] },
  library: { type: "library", label: "资源库", hint: "从我的作品里选一件", group: "input", tone: "neutral", icon: LibraryBig, width: 248, accepts: [] },
  text: { type: "text", label: "文本", hint: "写一段固定文字", group: "input", tone: "neutral", icon: Type, width: 248, accepts: [] },
  dropdown: { type: "dropdown", label: "Dropdown", hint: "准备几个选项，运行时用选中的那个", group: "input", tone: "neutral", icon: ListChecks, width: 248, accepts: [] },
  gen_text: { type: "gen_text", label: "文本生成", hint: "按提示词和上游内容写出文字", group: "generate", tone: "ember", icon: PenLine, width: 288, accepts: ["text", "image", "video"] },
  gen_image: { type: "gen_image", label: "图片生成", hint: "按提示词和参考图生成一张图", group: "generate", tone: "ember", icon: ImagePlus, width: 288, accepts: ["text", "image"] },
  gen_video: { type: "gen_video", label: "视频生成", hint: "按提示词和素材生成一段视频", group: "generate", tone: "spark", icon: Clapperboard, width: 288, accepts: ["text", "image", "video"] },
  gen_voice: { type: "gen_voice", label: "语音生成", hint: "把文字读成语音", group: "generate", tone: "spark", icon: AudioLines, width: 288, accepts: ["text"] },
  note: { type: "note", label: "便签", hint: "写说明，不参与运行", group: "note", tone: "neutral", icon: StickyNote, width: 220, accepts: [] },
};

export const TOOLBAR_GROUPS: ReadonlyArray<{ label: string; types: readonly NodeType[] }> = [
  { label: "输入", types: ["upload", "library", "text", "dropdown"] },
  { label: "生成", types: ["gen_text", "gen_image", "gen_video", "gen_voice"] },
  { label: "标注", types: ["note"] },
];

export const TOOLBAR_ORDER: readonly NodeType[] = TOOLBAR_GROUPS.flatMap((g) => g.types);

/** 模版编辑器里不能新建的节点（第 4 批 E7 / D43）：这两种的新建入口都要先选文件或作品。 */
const TEMPLATE_LOCKED_TYPES: ReadonlySet<NodeType> = new Set<NodeType>(["upload", "library"]);
const TEMPLATE_GROUPS: ReadonlyArray<{ label: string; types: readonly NodeType[] }> = TOOLBAR_GROUPS.map((group) => ({
  label: group.label,
  types: group.types.filter((type) => !TEMPLATE_LOCKED_TYPES.has(type)),
})).filter((group) => group.types.length > 0);

/** 工具栏与空白引导里能新建的节点：画布编辑页原样，模版编辑器去掉上传与资源库。 */
export function addableGroups(templateEdit: boolean): ReadonlyArray<{ label: string; types: readonly NodeType[] }> {
  return templateEdit ? TEMPLATE_GROUPS : TOOLBAR_GROUPS;
}

/**
 * 还没量到尺寸时按多高算一张卡片（画布坐标）：新建时找空位用。上传 / 资源库按竖图预览，生成节点按没有结果、
 * 一行提示词的样子；量到了就以实际尺寸为准。
 */
const ESTIMATED_CARD_HEIGHT: Record<NodeType, number> = {
  upload: 448,
  library: 448,
  text: 132,
  dropdown: 104,
  gen_text: 128,
  gen_image: 128,
  gen_video: 128,
  gen_voice: 128,
  note: 112,
};

export function estimatedCardHeight(type: NodeType): number {
  return ESTIMATED_CARD_HEIGHT[type];
}

export const MEDIA_LABEL: Record<Media, string> = { image: "图片", video: "视频", audio: "音频", text: "文本" };

export function defaultNodeData<T extends NodeType>(type: T): NodeDataMap[T] {
  const defaults: NodeDataMap = {
    upload: { asset_id: null, media: null },
    library: { asset_id: null, media: null, from_kind: null },
    text: { text: "" },
    dropdown: { options: [], selected: null },
    note: { text: "" },
    gen_text: { model_id: null, prompt: "", text_order: [], images: [] },
    gen_image: { family_id: null, prompt: "", params: {}, text_order: [], images: [] },
    gen_video: {
      family_id: null,
      // A-2：新建视频节点默认首尾帧，接上图片就能直接用（文生视频要在浮层里切）
      mode: "first_last",
      prompt: "",
      params: {},
      text_order: [],
      first: null,
      last: null,
      refs: [],
      ref_video: null,
      edit_video: null,
      overflow: [],
    },
    gen_voice: { model_id: null, text: "", text_order: [], voice_id: null, style: null, params: {} },
  };
  return defaults[type];
}

export function createNode<T extends NodeType>(
  type: T,
  position: { x: number; y: number },
  name: string,
  data: Partial<NodeDataMap[T]> = {},
): CanvasNode {
  const node: CanvasNodeOf<T> = {
    type,
    x: Math.round(position.x),
    y: Math.round(position.y),
    name,
    data: { ...defaultNodeData(type), ...data },
  };
  return node as CanvasNode;
}
