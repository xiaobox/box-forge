import type { GenerationStatus } from "./types";

/** 与 shared/components/forge/Tag.tsx 的变体结构性对齐（不 import，避免 lib → shared 反向依赖）。 */
export type StatusTagVariant = "neutral" | "spark" | "success" | "warning" | "error";

export interface StatusDisplay {
  /** 工坊语气中文标签 —— 全站 generation status 徽标的唯一文案来源。 */
  label: string;
  /** 对应 <Tag> 语义色变体。 */
  tagVariant: StatusTagVariant;
}

/** generation status → 工坊中文 + 语义色 的单一映射。
 *  UI 不再直渲 `queued` / `succeeded` 等英文枚举；新增状态先补这里。 */
export const STATUS_DISPLAY: Record<GenerationStatus, StatusDisplay> = {
  queued: { label: "排队中", tagVariant: "neutral" },
  running: { label: "锻造中", tagVariant: "spark" },
  succeeded: { label: "已出炉", tagVariant: "success" },
  partial: { label: "部分出炉", tagVariant: "warning" },
  failed: { label: "锻造失败", tagVariant: "error" },
  cancelled: { label: "已取消", tagVariant: "neutral" },
};

/** 容错入口：未知字符串（后端新增枚举先于前端发布）回退原文 + neutral，不抛错。 */
export function statusDisplay(status: string): StatusDisplay {
  return (
    STATUS_DISPLAY[status as GenerationStatus] ?? {
      label: status,
      tagVariant: "neutral",
    }
  );
}

export function statusLabel(status: string): string {
  return statusDisplay(status).label;
}

export function statusTagVariant(status: string): StatusTagVariant {
  return statusDisplay(status).tagVariant;
}
