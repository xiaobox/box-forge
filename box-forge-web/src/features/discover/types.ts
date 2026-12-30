import type { CanvasRef } from "../../lib/types";

export interface DiscoverAuthor {
  name: string;
  avatar_url: string | null;
}

export interface DiscoverItem {
  asset_id: string;
  /** Asset 媒体类型（用于视频播放判断）。 */
  kind: "image" | "video";
  /** 发现页分类桶：image / video / digital_human。后端兜底 null（老数据）。 */
  category?: "image" | "video" | "digital_human" | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  thumbnail_url: string | null;
  /** 900px WebP 卡片高清预览(2026-06-09);无 card 时为 null,旧 feed 行缺省,前端退 thumb。 */
  card_preview_url?: string | null;
  display_url: string;
  author: DiscoverAuthor;
  model_id: string;
  prompt: string;
  /** 历史 generation 的 raw params dict;lightbox 展示「生成参数」+ seed。
   *  老 generation 可能 NULL,后端兜底 {}。 */
  params?: Record<string, unknown>;
  created_at: string;
  generation_id: string;
  /** 同一 generation 的全部 output asset_id(包含 asset_id 自己),顺序 = generation.output_asset_ids。
   *  length > 1 时 lightbox 渲染兄弟图导航(底部 thumb 条 + 左右箭头)。老 feed 行 default []。 */
  sibling_asset_ids?: string[];
  /** 当前登录用户是否为该作品拥有者;lightbox 据此切按钮文案
   *  「再次生成」/「做同款」,两种 ownership 都可点。后端兜底 false。 */
  is_mine?: boolean;
  /** 被收藏次数（公开社交信号）。后端兜底 0。 */
  favorite_count?: number;
  project_id?: string | null;
  project_name?: string | null;
  project_color?: string | null;
  project_icon_url?: string | null;
  team_id?: string | null;
  team_name?: string | null;
  team_color?: string | null;
  secondary_team_id?: string | null;
  secondary_team_name?: string | null;
  secondary_team_color?: string | null;
  /** 智能标签（受控词表，跨 主体/用途/风格/色调 4 轴）。DB NULL（未打标）后端兜底 []，老 feed 行 default []。 */
  auto_tags?: string[];
  /** VLM 打标时顺带产出的自由关键词(非受控词表,仅供关键词联想/展示)。老 feed 行缺省。 */
  keywords?: string[];
  /** VLM 一句 ≤40 字中文画面描述;未打标或老 feed 行为 null/缺省。 */
  caption?: string | null;
  /** 文本作品摘要 / 字数（mirror AssetPreview）；文本不进发现页与收藏，恒为 null / 缺省。 */
  text_excerpt?: string | null;
  char_count?: number | null;
  /** 作品来源（mirror AssetPreview.canvas_ref）：发现页恒为 null，收藏页的画布作品有值。 */
  canvas_ref?: CanvasRef | null;
}

export interface DiscoverTagCount {
  tag: string;
  count: number;
}

export interface DiscoverTagAxis {
  axis: string;
  tags: DiscoverTagCount[];
}

export interface DiscoverTagsResponse {
  version: number;
  axes: DiscoverTagAxis[];
}

export interface SecondaryTeamBrief {
  id: string;
  name: string;
  color: string | null;
}

export interface TeamBrief {
  id: string;
  name: string;
  color: string | null;
  secondary_teams: SecondaryTeamBrief[];
}

export interface DiscoverFacetKeyword {
  keyword: string;
  /** null = 按样本估算的排序（筛选范围超过后端采样上限），不渲染数字。 */
  count: number | null;
}

export interface DiscoverFacetTag {
  tag: string;
  axis: string;
  /** 同 DiscoverFacetKeyword.count。 */
  count: number | null;
}

/** 顺藤摸瓜：当前筛选下的高频关键词(≤8)/标签(≤6),已选中的排除。
 *  走独立端点 GET /discover/facets（与 feed 同一套筛选参数）,不再挂在 feed 首页上。 */
export interface DiscoverFacets {
  keywords: DiscoverFacetKeyword[];
  tags: DiscoverFacetTag[];
}

export interface DiscoverFeedPage {
  items: DiscoverItem[];
  next_cursor: string | null;
  /** 当前筛选下的命中总数(q/tags 等窄筛条件下有意义);无该信息时为 null,老响应缺省。 */
  total?: number | null;
  /** 后端恒 null（顺藤摸瓜改走 /discover/facets）,字段保留只为兼容;老响应缺省。 */
  facets?: DiscoverFacets | null;
}

export interface DiscoverModelCount {
  model_id: string;
  kind: "image" | "video" | "digital_human";
  count: number;
}

export interface DiscoverStats {
  total: number;
  image_count: number;
  video_count: number;
  digital_human_count: number;
  models: DiscoverModelCount[];
}

export interface DiscoverKeywordCount {
  keyword: string;
  count: number;
}

export interface DiscoverKeywordsResponse {
  items: DiscoverKeywordCount[];
}
