/**
 * 使用统计 + 用户作品页契约 —— mirror `box-forge-api/app/schemas/admin_usage.py`。
 *
 * 字段名 / 形态与后端 Pydantic schema 逐字对齐（snake_case）。
 * 计数口径：
 * - summary + row.day/week/month/total/image/video/digital_human/audio/text 是 generation 历史任务数。
 * - asset_summary + row.asset_* 是 generated 作品数，含已删除历史产物。
 * 项目维度活值 / 团队维度冻结快照；能力类型 image / video / digital_human / audio / text 五分。
 */

import type { Generation } from "../../../lib/types";

/** 统计维度：按项目 / 按团队 / 按个人。 */
export type UsageDimension = "project" | "team" | "user";

/** 页面展示口径：作品数 / 任务数。 */
export type UsageMetric = "asset" | "task";

/** 一个时间窗（今日 / 本周 / 本月）的总 / 图 / 视频 / 数字人 / 语音 / 文本拆分。 */
export interface UsagePeriodCount {
  total: number;
  image: number;
  video: number;
  digital_human: number;
  audio: number;
  text: number;
}

/** summary：三时间窗各自的分类拆分（维度无关）。 */
export interface UsageSummary {
  day: UsagePeriodCount;
  week: UsagePeriodCount;
  month: UsagePeriodCount;
}

/** 明细表一行：维度键 + 展示字段 + 任务数 + 历史产出作品数。 */
export interface UsageRow {
  /** project_id / "primary|secondary" / user_id（null = 未分配聚合行）。 */
  key: string | null;
  /** 展示名（项目名 / 团队 label / 用户名，英文优先）。 */
  label: string;
  /** 仅 dimension=user 非空：中英双名拼接，供切换器中英文搜索（label 已英文优先）。 */
  search?: string | null;
  /** 副标题（项目 owner·状态 / 一级团队 / 当前团队）。 */
  sublabel: string | null;
  /** 排名标签 / 条形图色（accent token 或 hex，可空）。 */
  color: string | null;
  /** 排名标签内文字（用户 initials 等），可空。 */
  badge: string | null;
  /** 仅 dimension=user 非空，给「查看作品」链接。 */
  user_id: string | null;
  /** 仅 dimension=user 有意义：成员已停用（有记录的停用成员都会标出；零产出的停用成员只有系统管理员的范围会补出来）。 */
  disabled?: boolean;
  day: number;
  week: number;
  month: number;
  total: number;
  image: number;
  video: number;
  digital_human: number;
  audio: number;
  text: number;
  asset_day: number;
  asset_week: number;
  asset_month: number;
  asset_total: number;
  asset_image: number;
  asset_video: number;
  asset_digital_human: number;
  asset_audio: number;
  asset_text: number;
}

/** GET /api/v1/admin/usage/stats 响应。 */
export interface UsageStats {
  dimension: UsageDimension;
  summary: UsageSummary;
  asset_summary: UsageSummary;
  rows: UsageRow[];
}

/** 用户作品页顶部身份头（端点自带，直访无 state 也能渲染头部）。 */
export interface UserWorksUser {
  id: string;
  name: string;
  initials: string | null;
  role: string;
  primary_team_label: string | null;
  secondary_team_label: string | null;
}

/** GET /api/v1/admin/usage/users/{userId}/works 响应。 */
export interface UserWorks {
  user: UserWorksUser;
  /** generation 维度，复用既有 Generation（GenerationOut）schema。 */
  generations: Generation[];
  /** keyset 续传：null = 翻到底。 */
  next_before: string | null;
  next_before_id: string | null;
}

/** 用户作品页切换器的范围内成员（第 4 批 spec §10.4；含零产出；系统管理员还含已停用成员）—— mirror `UsageMemberOut`。 */
export interface UsageMember {
  user_id: string;
  name: string;
  /** 中英双名，本地过滤用。 */
  search: string;
  initials: string | null;
  primary_team_label: string | null;
  secondary_team_label: string | null;
  /** 已停用（只有系统管理员的范围会列出停用成员）。 */
  disabled?: boolean;
}
