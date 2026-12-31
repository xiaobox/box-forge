import type { ProjectColor } from "../lib/types";

/** 预设色板（ADR-6）——色键映 swatch hex。取自 接口约定，对比度已过 AA。 */
export const PROJECT_COLORS: Record<ProjectColor, string> = {
  ember: "#53554D",
  spark: "#42668C",
  success: "#376B55",
  warning: "#8B6225",
  error: "#954951",
  iris: "#655C82",
};

export const PROJECT_COLOR_KEYS = [
  "ember",
  "spark",
  "success",
  "warning",
  "error",
  "iris",
] as const;

/** null / 未知色键回退 ember（无配色项目的兜底底色）。 */
export function swatchHex(color: string | null): string {
  if (color && color in PROJECT_COLORS) {
    return PROJECT_COLORS[color as ProjectColor];
  }
  return PROJECT_COLORS.ember;
}

/** UI 色点渲染：项目色键转 hex；已有 CSS 颜色（如团队 hex）保持不变。 */
export function resolveSwatchColor(color: string | null): string | null {
  if (!color) return null;
  if (color in PROJECT_COLORS) {
    return PROJECT_COLORS[color as ProjectColor];
  }
  return color;
}
