import type { ActiveProject, ActiveProjectColor, GenerationKind } from "../../../../lib/types";

/** KIND 段控值：全部 / 图片 / 视频 / 数字人 / 语音 / 文本（mirror discover KindSegmented）。 */
export type WorksKindFilter = "all" | "image" | "video" | "digital_human" | "audio" | "text";
/** DATE 段控值：今日 / 本周 / 本月 / 全部（转 since 下界）。 */
export type WorksDateFilter = "today" | "week" | "month" | "all";

/** 该页项目筛选用的项目（由 /api/v1/projects 的 ActiveProject 映射而来）。 */
export interface WorksProject {
  id: string;
  name: string;
  color: ActiveProjectColor | null;
  iconUrl: string | null;
}

/** ActiveProject（后端 snake_case）→ WorksProject（页面 camelCase）。 */
export function activeProjectToWorksProject(p: ActiveProject): WorksProject {
  return { id: p.id, name: p.name, color: p.color, iconUrl: p.icon_url };
}

/**
 * KIND 段控值 → 后端 generation.kind 过滤数组。
 * 视频含 t2v + i2v，**不含** digital_human/audio（数字人 / 语音各自独立一级分类，spec §0 三铁律）。
 * 与 Library 的 kindFilterToServer 同口径。
 */
export function worksKindToServer(kind: WorksKindFilter): GenerationKind[] | undefined {
  if (kind === "all") return undefined;
  if (kind === "image") return ["text_to_image"];
  if (kind === "digital_human") return ["digital_human"];
  if (kind === "audio") return ["text_to_speech"];
  if (kind === "text") return ["text_generation"];
  return ["text_to_video", "image_to_video"];
}

/** DATE 段控值 → since 下界（ISO 字符串）。全部 = 无下界。与 Library dateFilterToSince 同口径。 */
export function worksDateToSince(date: WorksDateFilter): string | undefined {
  if (date === "all") return undefined;
  const now = Date.now();
  if (date === "today") return new Date(now - 86_400_000).toISOString();
  if (date === "week") return new Date(now - 7 * 86_400_000).toISOString();
  return new Date(now - 30 * 86_400_000).toISOString();
}
