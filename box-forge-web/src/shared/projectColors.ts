import type { ProjectColor } from "../lib/types";

/** 预设色板（ADR-6）——色键映 swatch hex。取自 接口约定，对比度已过 AA。 */
export const PROJECT_COLORS: Record<ProjectColor, string> = {
  ember: "#D91F35",
  spark: "#4A8DFF",
  success: "#4CAF6A",
  warning: "#FFB454",
  error: "#D9786C",
  iris: "#FF5BC2",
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
