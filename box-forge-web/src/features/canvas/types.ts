/** 画布模块类型：逐字镜像后端 app/schemas/canvas.py 与 spec §3.2 的画布文档。 */

export type NodeType =
  | "upload"
  | "library"
  | "text"
  | "dropdown"
  | "gen_text"
  | "gen_image"
  | "gen_video"
  | "gen_voice"
  | "note";
export type Media = "image" | "video" | "audio" | "text";
export type VideoMode = "t2v" | "first" | "first_last" | "reference" | "edit";
/** 上游连线或本机附件（spec §3.2）。 */
export type Ref = { edge: string } | { asset: string };

export interface UploadData {
  asset_id: string | null;
  media: "image" | "video" | "audio" | null;
}
export interface LibraryData {
  asset_id: string | null;
  media: Media | null;
  from_kind: string | null;
}
export interface TextData {
  text: string;
}
export interface DropdownData {
  options: string[];
  selected: string | null;
}
export interface NoteData {
  text: string;
}
export interface GenTextData {
  model_id: string | null;
  prompt: string;
  text_order: string[];
  images: Ref[];
  /** 要解析的视频（最多一段）。可选键：没接过视频的节点没有它，缺省与 null 同义（spec 2026-10-12 §4.1）。 */
  ref_video?: Ref | null;
}
export interface GenImageData {
  family_id: string | null;
  prompt: string;
  params: Record<string, unknown>;
  text_order: string[];
  images: Ref[];
}
export interface GenVideoData {
  family_id: string | null;
  mode: VideoMode;
  prompt: string;
  params: Record<string, unknown>;
  text_order: string[];
  first: Ref | null;
  last: Ref | null;
  refs: Ref[];
  ref_video: Ref | null;
  edit_video: Ref | null;
  overflow: Ref[];
}
export interface GenVoiceData {
  model_id: string | null;
  text: string;
  text_order: string[];
  voice_id: string | null;
  style: string | null;
  params: Record<string, unknown>;
}

export interface NodeDataMap {
  upload: UploadData;
  library: LibraryData;
  text: TextData;
  dropdown: DropdownData;
  note: NoteData;
  gen_text: GenTextData;
  gen_image: GenImageData;
  gen_video: GenVideoData;
  gen_voice: GenVoiceData;
}

export interface CanvasNodeOf<T extends NodeType> {
  type: T;
  x: number;
  y: number;
  w?: number;
  h?: number;
  name: string;
  data: NodeDataMap[T];
}
export type CanvasNode = { [T in NodeType]: CanvasNodeOf<T> }[NodeType];

export interface CanvasEdge {
  source: string;
  target: string;
}

export interface CanvasSnapshot {
  nodes: Record<string, CanvasNode>;
  edges: Record<string, CanvasEdge>;
}

/** 画布上一处位置：["nodes", "abc123", "data", "text"]。 */
export type CanvasPath = Array<string | number>;

export interface CanvasOp {
  op: "add" | "set" | "del";
  path: CanvasPath;
  value?: unknown;
  if_match?: unknown;
}

export type CanvasWriteOrigin = "user";

export interface CanvasOpsBody {
  base_seq: number;
  client_op_id: string;
  origin: CanvasWriteOrigin;
  ops: CanvasOp[];
}

export interface CanvasRejection {
  index: number;
  reason: string;
}

export interface CanvasOpsResult {
  seq: number;
  applied: CanvasOp[];
  rejected: CanvasRejection[];
  duplicate: boolean;
}

export interface CanvasThumbNode {
  x: number;
  y: number;
  w: number;
  h: number;
  group: "input" | "generate" | "note";
}

export interface CanvasThumbnail {
  nodes: CanvasThumbNode[];
  edges: Array<[number, number]>;
}

export interface CanvasListItem {
  id: string;
  title: string;
  pinned: boolean;
  project_id: string | null;
  project_name: string | null;
  project_color: string | null;
  project_icon_url: string | null;
  created_at: string;
  updated_at: string;
  thumbnail: CanvasThumbnail | null;
}

export interface CanvasListPage {
  items: CanvasListItem[];
  next_cursor: string | null;
}

export interface CanvasDoc extends CanvasListItem {
  seq: number;
  schema_version: number;
  snapshot: CanvasSnapshot;
  owner: { id: string; name: string };
  readonly: boolean;
  max_nodes: number;
}

export interface CanvasAssetPreview {
  asset_id: string;
  available: boolean;
  media?: Media | null;
  mime_type?: string | null;
  width?: number | null;
  height?: number | null;
  duration_seconds?: number | null;
  card_url?: string | null;
  thumb_url?: string | null;
  media_url?: string | null;
  name?: string | null;
  text_excerpt?: string | null;
  /** 生成的作品所属的生成记录（完整预览取提示词、模型、参数）；上传的素材为空。 */
  generation_id?: string | null;
}

export type LibraryTab = "image" | "video" | "digital_human" | "audio" | "text";

export interface CanvasLibraryItem {
  asset_id: string;
  media: Media;
  from_kind: string;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  preview_url: string | null;
  media_url: string | null;
  text_excerpt: string | null;
  prompt: string;
  model_id: string;
  created_at: string;
}

export interface CanvasLibraryPage {
  items: CanvasLibraryItem[];
  next_cursor: string | null;
}

/** 画布模型目录（GET /api/v1/canvas/models，第一部分 C3）：只含当前用户有权用、未下线的。 */
export interface CanvasTextModel {
  model_id: string;
  name: string;
  /** 能看图（连入图片后只列能看图的，spec §6.3）。 */
  vision: boolean;
  /** 能看视频（连入视频后只列能看的）。旧版后端不返回这个字段，缺省按不能看。 */
  video?: boolean;
  /** 新建文本节点默认选它。 */
  default: boolean;
}

export interface CanvasImageSeries {
  id: string;
  name: string;
  /** 没有参考图时用的具体模型；无权或没有时为空。 */
  t2i: string | null;
  /** 有参考图时用的具体模型。 */
  edit: string | null;
  /** 带参考图版本的参考图上限；没有带参考图版本时为 0。 */
  max_images: number;
}

export interface CanvasVideoModeEntry {
  mode: VideoMode;
  model_id: string;
  min_images: number;
  max_images: number;
  /** 首尾帧模式下尾帧必填。 */
  tail_required: boolean;
  /** 参考图模式可带参考视频。 */
  ref_video: boolean;
}

export interface CanvasVideoSeries {
  id: string;
  name: string;
  modes: CanvasVideoModeEntry[];
}

export interface CanvasVoiceModel {
  model_id: string;
  name: string;
}

export interface CanvasModelCatalog {
  text: CanvasTextModel[];
  image: CanvasImageSeries[];
  video: CanvasVideoSeries[];
  voice: CanvasVoiceModel[];
}

export type RunStatus = "running" | "stopping" | "succeeded" | "failed" | "stopped";
export type RunTrigger = "node" | "retry" | "copy" | "all";

export interface CanvasRun {
  id: string;
  status: RunStatus;
  trigger: RunTrigger;
  target_node_id: string | null;
  created_at: string;
  finished_at: string | null;
  /** 计划里的节点（运行全部为依赖顺序）；后端恒给出。 */
  plan?: string[];
}

/** 节点运行记录的原始状态（推送 node_run 事件里的 status）。 */
export type NodeRunStatus = "pending" | "waiting" | "submitted" | "succeeded" | "failed" | "skipped" | "stopped" | "reused";
/** 状态投影给卡片 / 浮层用的状态（第一部分 C7）。 */
export type NodeStateStatus = "idle" | "waiting" | "running" | "succeeded" | "failed" | "skipped" | "stopped" | "reused";
export type ModelIssue = "no_permission" | "offline" | "incompatible";

export interface CanvasNodeState {
  status: NodeStateStatus;
  node_run_id: string | null;
  attempt: number | null;
  generation_id: string | null;
  /** 提交给模型的时间：卡片计时从这里算；排队 / 准备中为空。 */
  started_at: string | null;
  output_asset_ids: string[];
  output_media: Media | null;
  error: { code: string; message: string } | null;
  stale: boolean;
  output_missing: boolean;
  model_issue: ModelIssue | null;
  /** 最近一次节点运行所属的批次；没运行过为空。 */
  run_id?: string | null;
  /**
   * 只在前端用、服务端不给：成功事件已写进缓存，这次的结果还没随下一次读回到达（事件不带产出）。卡片按运行中的高度
   * 保留结果区放闪光占位，不显示旧结果与「需要重新生成」；任何一次追上的读回都会清掉它。
   */
  awaiting_output?: boolean;
}

export interface CanvasState {
  active_run: CanvasRun | null;
  /** 只含文档里的生成节点。 */
  nodes: Record<string, CanvasNodeState>;
}

/**
 * 运行前检查的一条问题。field 不收窄成枚举：除 C4 字段表外，未绑定连线的问题挂在来源节点、字段 upstream，
 * 声音要求是 style，节点不在是 node；以后加字段也不丢。
 */
export interface CanvasProblem {
  node_id: string;
  field: string;
  code: string;
  message: string;
  detail?: string | null;
  /** 检查哪个生成节点时报出来的：运行全部按它打开浮层。 */
  subject?: string | null;
}

/** 运行全部里一个节点要调用模型的原因（后端按现有信息分得清的才给）。 */
export type RunAllReason = "never" | "last_unfinished" | "result_unavailable" | "upstream" | "changed";

/** 运行全部确认弹窗的明细：一个生成节点会调用模型还是沿用上次结果；调用的给原因。 */
export interface CanvasRunDecision {
  node_id: string;
  name: string;
  action: "call" | "reuse";
  category?: "text" | "image" | "video" | "audio" | null;
  reason?: RunAllReason | null;
}

export interface CanvasRunPreview {
  ok: boolean;
  problems: CanvasProblem[];
  counts: { text: number; image: number; video: number; audio: number };
  reuse: number;
  /** 运行全部且检查通过时给出，创建时原样带回。 */
  preview_digest?: string | null;
  /** 只有运行全部给（按计划顺序）。 */
  decisions?: CanvasRunDecision[];
}

export interface NodeRunLocation {
  canvas_id: string;
  node_id: string;
}

/** 模版归属人（系统模版为空）。 */
export interface CanvasTemplateOwner {
  id: string;
  name: string;
}

/** 模版封面（第 4 批 spec §5.5）：视频优先、否则图片；都没有时不给，卡片画流程缩略图。 */
export interface CanvasTemplateCover {
  media: "image" | "video";
  /** 卡片图 > 缩略图 >（图片）原图；上传的视频没有派生图时为空，用 video_url#t=0.1 取首帧。 */
  poster_url: string | null;
  video_url: string | null;
  duration_seconds: number | null;
}

export interface CanvasTemplateListItem {
  id: string;
  title: string;
  is_system: boolean;
  /** 随代码发布的内置示例：只读，排最前（spec 2026-10-07）。 */
  is_example: boolean;
  owner: CanvasTemplateOwner | null;
  is_mine: boolean;
  /** 当前查看者能不能重命名 / 删除（第一个文件 D33）。 */
  can_maintain: boolean;
  /** 只在查看者能维护、源画布还在且归自己时给（第一个文件 D33）。 */
  source_canvas_id: string | null;
  /** 卡片「⋯」重命名直接带上它，不必先取详情（spec §8.2，2026-10-06 订正）。 */
  version: number;
  updated_at: string;
  node_count: number;
  cover: CanvasTemplateCover | null;
  /** 只在没有封面时给。 */
  thumbnail: CanvasThumbnail | null;
}

/** 重命名只要这三项：模版库卡片与管理中心表格行都能直接传（第 4 批 4b）。 */
export type TemplateRenameTarget = Pick<CanvasTemplateListItem, "id" | "title" | "version">;

export interface CanvasTemplateListPage {
  items: CanvasTemplateListItem[];
  next_cursor: string | null;
}

export type TemplateModelIssue = ModelIssue;

export interface CanvasTemplateExample {
  asset_id: string;
  media: Media;
  generated_at: string;
}

export interface CanvasTemplateDetail {
  id: string;
  title: string;
  version: number;
  is_system: boolean;
  /** 随代码发布的内置示例：只读，排最前（spec 2026-10-07）。 */
  is_example: boolean;
  owner: CanvasTemplateOwner | null;
  is_mine: boolean;
  can_maintain: boolean;
  source_canvas_id: string | null;
  updated_at: string;
  node_count: number;
  snapshot: CanvasSnapshot;
  /** 生成节点 id → 示例结果（示例文件 id）。 */
  examples: Record<string, CanvasTemplateExample>;
  /** 按查看者算；没有问题的节点不出现。 */
  model_issues: Record<string, TemplateModelIssue>;
}

/** 模版编辑器保存（PUT /canvas-templates/{id}，计划 C41）。 */
export interface CanvasTemplateSaveBody {
  version: number;
  title: string;
  snapshot: CanvasSnapshot;
  /** 显式移除的示例结果（节点 id，计划 D41）。 */
  removed_examples: string[];
}

export interface TemplateSkippedResult {
  node_id: string;
  name: string;
  reason: "changed" | "cannot_generate";
}

export interface TemplatePublishTarget {
  template_id: string;
  title: string;
  version: number;
  status: "updatable" | "deleted" | "not_maintainable";
}

export interface TemplatePublishPreview {
  canvas_title: string;
  node_count: number;
  /** 本机上传。 */
  uploads: CanvasAssetPreview[];
  /** 来自我的作品（资源库与从作品中选的附件）。 */
  works: CanvasAssetPreview[];
  /** 会带上示例结果的节点数。 */
  result_count: number;
  skipped_results: TemplateSkippedResult[];
  /** 这张画布发布过的那个模版（含已删除）。 */
  target: TemplatePublishTarget | null;
  assets_digest: string;
  can_publish_system: boolean;
}

export interface TemplatePublishBody {
  mode: "new" | "update";
  title: string;
  template_id?: string | null;
  template_version?: number | null;
  assets_digest: string;
  as_system?: boolean;
}

export interface TemplatePublishResult {
  template_id: string;
  version: number;
  title: string;
  created: boolean;
}

export interface CanvasTemplateApplyResult {
  seq: number;
  client_op_id: string;
  /** 落地的写入：前端据此建一步撤销（C50）。 */
  ops: CanvasOp[];
  source_template_id: string;
}

export interface CanvasTemplateMeta {
  id: string;
  title: string;
  version: number;
  updated_at: string;
}
