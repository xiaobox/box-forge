/**
 * Shared API types — mirrors `box-forge-api/app/schemas/*.py` field-for-field.
 *
 * Keep field names / shapes in sync with backend Pydantic schemas (snake_case).
 * t2i / t2v / i2v / library / shared all import from here so model-selector,
 * forms, and SSE consumers share one source of truth.
 */

/** generation.kind / models.kind — matches backend Literal. */
export type GenerationKind =
  | "text_to_image"
  | "text_to_video"
  | "image_to_video"
  | "digital_human"
  | "text_to_speech"
  | "text_generation";

/** generations.status — matches backend Literal.
 *  'partial' = some assets persisted but not all (spec 2026-05-11 §5.3) */
export type GenerationStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "partial"
  | "failed"
  | "cancelled";

export type AssetKind = "image" | "video" | "audio" | "text";

/** Lightweight preview metadata attached to GenerationOut.output_assets. */
export interface AssetPreview {
  asset_id: string;
  kind: AssetKind;
  mime_type: string;
  preview_url: string | null;
  thumbnail_url: string | null;
  card_preview_url?: string | null;
  favorite_count?: number;
  project_id?: string | null;
  project_name?: string | null;
  project_color?: string | null;
  project_icon_url?: string | null;
  creator_primary_team_id?: string | null;
  team_name?: string | null;
  team_color?: string | null;
  secondary_team_name?: string | null;
  secondary_team_color?: string | null;
  /** 语音（text_to_speech）作品「时长 mm:ss」徽标用；其余 kind 恒为 null/undefined。 */
  duration_seconds?: number | null;
  /** 文本作品（kind=text）卡片摘要（前 300 字）与字数；其余 kind 恒为 null / undefined。 */
  text_excerpt?: string | null;
  char_count?: number | null;
  /** 来自画布（spec §5.5）；非画布作品为 null。作品级字段：DiscoverItem 同名。 */
  canvas_ref?: CanvasRef | null;
}

/** Mirrors `CanvasRefOut`：作品来自哪张画布的哪个节点（spec §5.5）。 */
export interface CanvasRef {
  canvas_id: string;
  canvas_title: string;
  node_id: string;
  node_name: string;
  is_own: boolean;
  openable: boolean;
  /** 查看者不是归属人、但能只读查看（管理员，第 4 批 E8）：作品详情直跳 /admin/canvases/{id}?node=。旧缓存里可能缺省，当假。 */
  readonly_openable?: boolean;
  unavailable_reason: "no_access" | "canvas_deleted" | "node_deleted" | null;
}

/** Mirrors `GenerationOut` (box-forge-api/app/schemas/generation.py). */
export type Generation = {
  id: string;
  user_id: string;
  kind: GenerationKind;
  model_id: string;
  status: GenerationStatus;
  prompt: string;
  project_id?: string | null;
  params: Record<string, unknown>;
  input_asset_ids: string[];
  output_asset_ids: string[];
  output_assets?: AssetPreview[];
  temporary_output_urls?: string[];
  error_code: string | null;
  error_message: string | null;
  queued_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  /** 来自画布的生成：所属节点运行（跳画布用，第一部分 C4 / D8）。 */
  canvas_node_run_id?: string | null;
};

/** Mirrors `GenerationCreate` (box-forge-api/app/schemas/generation.py). */
export type GenerationCreate = {
  kind: GenerationKind;
  model_id: string;
  prompt: string;
  params: Record<string, unknown>;
  input_asset_ids?: string[];
  project_id?: string | null; // 作品归属项目；省略/无效时后端兜底落默认项目
};

/** Mirrors `ImageInputSlot` (model registry → /api/v1/models response). */
export interface ImageSlot {
  key: string;
  label: string;
  required: boolean;
  description: string;
  /** 默认 1（单张 picker）；>1 时是 multi-bag（一个 picker 装多张）。 */
  max_count: number;
  /** 模型级参考图字节上限；空值表示沿用平台默认图片上传上限。 */
  max_bytes?: number | null;
  /** `model` = 上游模型硬限制；`platform` = box-forge 默认上传/预检上限。 */
  max_bytes_source?: "model" | "platform";
  /** 模型级参考图格式白名单；空值表示沿用平台默认 JPG/PNG/WebP。 */
  allowed_mime_types?: string[];
  min_width?: number | null;
  min_height?: number | null;
  max_width?: number | null;
  max_height?: number | null;
  min_aspect_ratio?: number | null;
  max_aspect_ratio?: number | null;
}

/** Mirrors `VideoSlot`（仅 Kling-O3 当前标注）。前端按此渲染 InputVideoPicker。 */
export interface VideoSlot {
  key: string;
  label: string;
  required: boolean;
  description: string;
  max_count: number;
  min_width?: number | null;
  min_height?: number | null;
  max_width?: number | null;
  max_height?: number | null;
  min_fps?: number | null;
  max_fps?: number | null;
}

export type ModelParamValue = string | number | boolean;

/** Mirrors `TtsVoiceOut` (box-forge-api/app/schemas/meta.py). */
export interface TtsVoice {
  voice_id: string;
  name: string;
  languages: string[];
  gender: string;
  description: string;
}

/** Mirrors `TtsSoundEffectOut` (box-forge-api/app/schemas/meta.py) —— 声音效果器档位。 */
export interface TtsSoundEffect {
  effect_id: string;
  name: string;
}

/** Mirrors `TtsInfoOut` (box-forge-api/app/schemas/meta.py) —— 三厂商能力矩阵，field-for-field。 */
export interface TtsInfo {
  voices: TtsVoice[];
  languages: string[];
  language_param: string;
  emotions: string[];
  speed_range: number[] | null;
  vol_range: number[] | null;
  pitch_range: number[] | null;
  formats: string[];
  sample_rates: number[];
  bitrates: number[];
  supports_pause_markup: boolean;
  interjections: string[];
  supports_pronunciation_dict: boolean;
  supports_voice_mix: boolean;
  supports_voice_modify: boolean;
  sound_effects: TtsSoundEffect[];
  supports_voice_clone: boolean;
  supports_emotion_control: boolean;
}

/** 能力类型（5 桶）。镜像后端 `derive_capability(kind)`：t2v + i2v 并归 "video"，
 *  关「视频」整类同时覆盖两者（spec ADR-5）。F7 策略树按此分组、AppShell 按此 gate 入口。
 *  "audio" = text_to_speech（Task 9）；"text" = text_generation（画布文本节点，2026-09-28）。 */
export type ModelCapability = "image" | "video" | "digital_human" | "audio" | "text";

/** Mirrors `ModelAvailabilityOut` (box-forge-api/app/schemas/meta.py → /api/v1/models/availability). */
export interface ModelAvailability {
  platform_model_ids: string[];
}

export interface PromptPolicy {
  limit_type: "hard" | "soft_truncate" | "product_cap";
  unit: "unicode_codepoints";
  max: number;
  source: string;
  verified_at: string;
  endpoint?: string | null;
  note: string;
}

/** Mirrors `ModelInfoOut` (box-forge-api/app/schemas/meta.py → /api/v1/models response). */
export interface ImageSizePolicy {
  presets: string[];
  dimension_separators?: string[];
  min_pixels: number;
  max_pixels: number;
  min_aspect_ratio?: number | null;
  max_aspect_ratio?: number | null;
}

export interface ModelInfo {
  max_output_images?: number;
  allows_image_only?: boolean;
  image_size_policy?: ImageSizePolicy | null;
  model_id: string;
  kind: GenerationKind;
  provider_name: string;
  /** 小写 vendor key（镜像后端 `derive_vendor`，与 ProviderIcon ProviderKey 同源）。
   *  ProviderIcon 上色 + F7 策略树厂商批量分组都靠它。两份分类逻辑必须永久同步
   *  （见 ProviderIcon.classifyModel 上方注释 / 兼容性约束）。*/
  vendor: string;
  /** 能力类型（镜像后端 `derive_capability(kind)`）。F7 按此分组 + gate。 */
  capability: ModelCapability;
  display_name: string;
  description: string;
  supported_params: Record<string, ModelParamValue[]>;
  default_params: Record<string, unknown>;
  image_input_slots: ImageSlot[];
  /** 视频输入槽。当前仅 Kling-O3 标注；undefined / [] 时前端不渲染 InputVideoPicker。 */
  video_input_slots?: VideoSlot[];
  /** 至少一张参考图或一段参考视频；两类槽位可各自保持 optional。 */
  requires_reference_media?: boolean;
  /** 文档支持 input.negative_prompt 的 model（如 kling-v3-omni）。前端据此条件渲染
   *  一个反向提示词 textarea；为 undefined / false 时不显示。 */
  supports_negative_prompt?: boolean;
  /** 文档支持多镜头自定义模式的 model（仅 kling-v3-omni）。前端据此渲染
   *  MultiShotEditor 折叠区；为 undefined / false 时不显示。 */
  supports_multi_shot?: boolean;
  /** 文档列出 seed 字段的 model。前端据此条件渲染一个 seed number input；
   *  为 undefined / false 时不显示（OpenAI/Gemini/Sora/Veo/Kling/Hailuo 等 doc 没
   *  列 seed 的 model，实测 UCloud 网关接受但上游忽略，所以这边只给真有效的 model 暴露）。 */
  supports_seed?: boolean;
  /** 十进制字符串边界；不能用 number，否则 int64 在浏览器里会丢精度。 */
  seed_min?: string | null;
  seed_max?: string | null;
  /** 后端模型合同下发的动态提交上限；前端只消费该值，不维护供应商常量。 */
  prompt_max_length: number;
  /** 后端模型合同下发的独立 negative_prompt 上限。 */
  negative_prompt_max_length: number;
  /** 可审计的模型提示词合同；兼容 scalar 仍用于现有 UI。 */
  prompt_policy?: PromptPolicy | null;
  negative_prompt_policy?: PromptPolicy | null;
  /** TTS 三厂商能力矩阵（capability="audio" 时非空）。非 TTS model 恒为 null。 */
  tts?: TtsInfo | null;
}

/** 多镜头自定义模式一条分镜行（与 useT2VForm 内部 state 对齐）。
 *  id 仅前端列表 key 用（删中间行不错位），提交 multi_prompt 时剥离。 */
export interface MultiPromptRow {
  id: string;
  prompt: string;
  duration: number;
}

/** SSE 单 generation 流的事件帧（GET /api/v1/sse/generations/{id}）。 */
export type SSEEvent = {
  type: "status" | "asset_added" | "done";
  payload: Record<string, unknown>;
};

/**
 * Library / generations 列表 kind 过滤值。
 * 目前与 GenerationKind 等价；保留别名以备未来加 "all" 等扩展值（参考 backlog §2）。
 */
export type GenerationKindFilter = GenerationKind;

/** Mirrors backend AssetDownloadUrlOut (box-forge-api/app/schemas/asset.py). */
export interface AssetDownloadUrl {
  download_url: string;
  thumbnail_url: string | null;
  card_preview_url?: string | null;
  expires_in: number;
  kind?: AssetKind;
  mime_type?: string | null;
  size_bytes?: number | null;
  width?: number | null;
  height?: number | null;
  /** TTS 结果卡「时长 mm:ss」用；无值时为 null。 */
  duration_seconds?: number | null;
}

/** Mirrors `AssetTextOut` (GET /api/v1/assets/{id}/text)：文本作品全文。 */
export interface AssetText {
  text: string;
  char_count: number;
  truncated: boolean;
}

/** Mirrors backend AssetBatchDeleteIn (box-forge-api/app/schemas/asset.py). */
export interface AssetBatchDeleteRequest {
  asset_ids: string[];
}

/** Mirrors backend AssetBatchDeleteOut (box-forge-api/app/schemas/asset.py). */
export interface AssetBatchDeleteResponse {
  deleted_count: number;
  not_found_count: number;
  deleted_ids: string[];
}

/** Mirrors backend AssetVideoCandidateOut (box-forge-api/app/schemas/asset.py).
 *  「从作品中选」视频候选条目 —— InputVideoPicker「从作品中选」modal 用。 */
export interface AssetVideoCandidate {
  asset_id: string;
  download_url: string;
  thumbnail_url: string | null;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number | null;
  prompt: string | null;
  model_id: string | null;
  created_at: string;
}

/** Mirrors backend AssetVideoCandidatesOut (box-forge-api/app/schemas/asset.py). */
export interface AssetVideoCandidatesPage {
  items: AssetVideoCandidate[];
  next_cursor: string | null;
}

/** 复用历史 generation 时 reconcile 产出的调整记录。UI 顶部 Tag 行用它解释「自动改了什么」。 */
export type ReuseAdjustment =
  | { kind: "model"; original: string; fallback: string }
  | {
      kind: "param";
      key: string;
      original: string | number | boolean;
      fallback: string | number | boolean;
    }
  | { kind: "asset"; original: string; slotIndex: number }
  | { kind: "kind_mismatch"; original: GenerationKind; pageKind: GenerationKind }
  /** 目标模型被「只看支持参考图」筛选排除，本次复用未回填（关闭筛选后可重试）。 */
  | { kind: "model_filtered"; original: string }
  /** TTS 复用：克隆参考音频已被删除，自动降级回内置音色（useTtsForm reuse 第三档兜底）。 */
  | { kind: "tts_clone_audio_lost" }
  /** 旧版参考媒体是 URL 粘贴形式（2026-08-06 前），无法映射回作品库素材，不回填。 */
  | { kind: "ref_media_dropped"; media: "video" | "audio" };

/** 后端 GenerationOut 的可重用快照（精简版，仅复用流程关心的字段）。 */
export interface GenerationReuseSnapshot {
  id: string;
  kind: GenerationKind;
  model_id: string;
  prompt: string;
  params: Record<string, unknown>;
  input_asset_ids: string[];
}

// ---------------------------------------------------------------------------
// API Tokens — mirrors box-forge-api/app/schemas/api_token.py field-for-field
// ---------------------------------------------------------------------------

/** POST /api/v1/api-tokens request body. Mirrors `ApiTokenCreate`. */
export interface ApiTokenCreate {
  name: string;
  expires_in_days?: number | null;
  scopes?: string[] | null;
}

/**
 * Response on POST /api/v1/api-tokens — contains plaintext `token` ONCE.
 * Mirrors `ApiTokenCreated`. Never cache; only keep in component-local state.
 */
export interface ApiTokenCreated {
  id: string;
  name: string;
  token_prefix: string;
  token: string; // full plaintext, one-time only
  scopes: string[];
  expires_at: string | null; // ISO 8601 datetime string
}

/** Response from GET /api/v1/api-tokens list — never contains plaintext. Mirrors `ApiTokenResponse`. */
export interface ApiToken {
  id: string;
  name: string;
  token_prefix: string;
  scopes: string[];
  expires_at: string | null; // ISO 8601 datetime string
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string; // ISO 8601 datetime string
}

// ── F9 生成页项目上下文 ──────────────────────────────────────
export type ActiveProjectColor =
  | "ember" | "spark" | "success" | "warning" | "error" | "iris";

/** mirror 后端 ActiveProjectOut（GET /api/v1/projects，仅 active）。 */
export interface ActiveProject {
  id: string;
  name: string;
  color: ActiveProjectColor | null;
  icon_url: string | null;
  status: "active";
  is_default: boolean;
}

// ─── F4 项目管理（admin/projects）——mirror app/schemas/project.py ───
export type ProjectStatus = "active" | "disabled";
export type ProjectColor = "ember" | "spark" | "success" | "warning" | "error" | "iris";

export interface Project {
  id: string;
  name: string;
  color: ProjectColor | null;
  status: ProjectStatus;
  is_default: boolean;
  usage_count: number;
  icon_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectCreate {
  name: string;
  color?: ProjectColor | null;
  icon_storage_key?: string | null;
}

export interface ProjectUpdate {
  name?: string;
  color?: ProjectColor | null;
  status?: ProjectStatus;
  icon_storage_key?: string | null;
}

export interface ProjectIconUpload {
  icon_storage_key: string;
}

/** mirror 后端 AdminStatsOut（GET /api/v1/admin/stats）——管理中心顶栏概览。 */
export interface AdminStats {
  project_count: number;
  primary_team_count: number;
  secondary_team_count: number;
  user_count: number;
  model_count: number;
}

// ─── F5 用户管理（admin/users）——mirror app/schemas/admin_user.py ───
export type UserRole = "system_admin" | "team_admin" | "member";

export interface TeamRef {
  id: string;
  name: string;
}

export type UserStatus = "active" | "disabled";

export interface UserAdminItem {
  id: string;
  display_name: string;
  feishu_open_id: string;
  avatar_url: string | null;
  role: UserRole;
  status: UserStatus;
  initials: string | null;
  primary_team: TeamRef | null;
  secondary_teams: TeamRef[];
  /** 系统管理员给这个成员单独开通了画布（C47）；不等于「能不能用画布」（团队开通、团队管理员自动可用另算）。 */
  canvas_enabled: boolean;
  created_at: string;
}

export interface UserListOut {
  items: UserAdminItem[];
  total: number;
}

export interface RoleUpdateInput {
  // 团队管理员的管辖范围 = TA 所在的一级团队（后端自动取），不在此单独指定。
  role: UserRole;
}

export interface TeamChangeInput {
  secondary_team_id: string | null;
}

export interface StatusUpdateInput {
  status: UserStatus;
}

/** Mirrors UserCanvasOut —— 成员单独开通画布的设置结果（C47）。 */
export interface UserCanvasOut {
  id: string;
  canvas_enabled: boolean;
}

/** Mirrors ProjectFacetOut —— 当前用户有作品的项目（Library 项目筛选用）。 */
export interface LibraryProjectFacet {
  project_id: string;
  name: string;
  color: string | null;
  icon_url: string | null;
  count: number;
}

// ─── F12 提示词风格库 ——mirror app/schemas/prompt_template.py（ActiveProject 复用 F9 的，见上）───
export type TemplateVisibility = "public" | "private";
export type TemplateScope = "public" | "mine";

export interface PromptTemplate {
  id: string;
  title: string;
  prompt: string;
  negative_prompt: string | null;
  visibility: TemplateVisibility;
  tags: string[];
  project_id: string | null;
  project_name: string | null;
  owner_name: string;
  owner_initials: string | null;
  is_mine: boolean;
  can_delete: boolean;
  created_at: string;
  updated_at: string;
}

export interface PromptTemplateCreateInput {
  title: string;
  prompt: string;
  negative_prompt?: string | null;
  visibility: TemplateVisibility;
  tags: string[];
  project_id?: string | null;
}

export interface PromptTemplateUpdateInput {
  title?: string;
  prompt?: string;
  negative_prompt?: string | null;
  visibility?: TemplateVisibility;
  tags?: string[];
  project_id?: string | null;
  clear_project?: boolean;
}

// --- 工具箱 · 精灵拆分（mirror app/toolkit/sprite/schemas.py）---
export type SpriteMethod = "auto" | "chroma" | "matting";

export interface ToolkitConfig {
  enabled: boolean;
  matting_enabled: boolean;
  max_upload_mb: number;
  methods: SpriteMethod[];
}

export interface SpriteInfo {
  bg: number[];
  uniform: boolean;
  saturated_channel: number | null;
  method_used: string;
  matting_fallback: boolean;
  size: [number, number];
  count: number;
  elapsed_ms: number;
  run_id: string;
}

export interface SpriteItem {
  index: number;
  name: string;
  bbox: [number, number, number, number];
  w: number;
  h: number;
  area: number;
  url: string;
}

export interface SpriteExtractResult {
  info: SpriteInfo;
  preview_url: string;
  source_url: string;
  sprites: SpriteItem[];
}

/** Mirrors `TtsPreviewRequest` / `TtsPreviewOut` (box-forge-api/app/schemas/tts.py). */
export interface TtsPreviewRequest {
  text: string;
  voice_id: string;
  voice_language: "zh" | "en";
  voice_speed: number;
}
export interface TtsPreviewResult {
  audio_url: string;
  token: string;
  content_type: string;
}

/** Mirrors `TtsVoicePreviewIn` (box-forge-api/app/schemas/tts.py) —— 音色试听（固定短句 + 全局缓存）。 */
export interface TtsVoicePreviewRequest {
  model_id: string;
  voice_id: string;
}
/** Mirrors `TtsVoicePreviewOut` (box-forge-api/app/schemas/tts.py). */
export interface TtsVoicePreviewResult {
  audio_url: string;
}

/** 服务端计算的功能使用、开放管理与内容管理资格。 */
export interface FeatureUserFlags {
  can_use: boolean;
  can_manage_access: boolean;
  can_admin_content: boolean;
}
export type FeatureAccessMap = Record<string, FeatureUserFlags>;
