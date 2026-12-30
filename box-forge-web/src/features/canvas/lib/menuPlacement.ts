import { TOOLBAR_GROUPS } from "./nodeRegistry";

/**
 * 画布上弹出物的定位规则（接口约定「画布」）：
 * - 菜单都限制在画布区里（顶栏、页面导航不算），离边至少 MENU_COLLISION_PADDING；高过可用空间就收起、在菜单里滚动。
 * - 从一个点弹出的菜单（拖线松手处的连线菜单）贴着指针向右下展开，靠右放不下翻到指针左边，靠下放不下翻到上边。
 * - 空白引导的「添加节点」面板优先在按钮下方；放不下翻到整块引导上方；两边都放不下就往上错开，但不盖住引导标题。
 * 数值是屏幕像素，与 Tailwind 刻度对应（见各常量说明）。
 */

/** 离画布边缘至少留这么多（= space-3）。 */
export const MENU_COLLISION_PADDING = 12;

/** 连线菜单的宽度（Tailwind w-52 = 13rem）：判断右边放不放得下。 */
export const CONNECT_MENU_WIDTH = 208;

/** 菜单与锚点（指针 / 按钮）之间的空隙（= space-1.5）。 */
export const MENU_SIDE_OFFSET = 6;

/** 从一个点弹出的菜单：右边（含离边距离）放得下就向右展开，否则翻到指针左边。 */
export function pointMenuAlign(pointX: number, boundsRight: number, width = CONNECT_MENU_WIDTH): "start" | "end" {
  return pointX + width + MENU_COLLISION_PADDING > boundsRight ? "end" : "start";
}

const HINT_OFFSET = 14;
/** 指针旁说明的最大宽度（Tailwind max-w-72 = 18rem）。 */
const HINT_MAX_WIDTH = 288;
/** 说明最多两行的高度：下方留不出这么多就翻到指针上方。 */
const HINT_ROOM = 56;

/** 指针旁一句话的位置：默认右下；靠右收回来、靠下翻到指针上方（above 时 top 是说明的下缘）。 */
export function hintPlacement(
  at: { x: number; y: number },
  view: { width: number; height: number },
): { left: number; top: number; above: boolean } {
  const left = Math.min(at.x + HINT_OFFSET, view.width - HINT_MAX_WIDTH - HINT_OFFSET);
  const above = at.y + HINT_OFFSET + HINT_ROOM > view.height;
  return { left, top: above ? at.y - HINT_OFFSET : at.y + HINT_OFFSET, above };
}

/** 菜单分组标题一行的高度（text-2xs + pt-1.5 + pb-1）。 */
const PANEL_LABEL_HEIGHT = 26;
/** 菜单一项的高度（text-sm + py-1.5）。 */
const MENU_ROW_HEIGHT = 32;
/** 面板内边距与描边（p-1 + 1px 边）。 */
const PANEL_CHROME = 10;

/** 「添加节点」三列面板的高度：分组标题 + 最长一列的行数。 */
export const ADD_NODE_PANEL_HEIGHT =
  PANEL_LABEL_HEIGHT + Math.max(...TOOLBAR_GROUPS.map((group) => group.types.length)) * MENU_ROW_HEIGHT + PANEL_CHROME;

/** 空白引导各部分的屏幕纵坐标：画布区上下缘、引导块顶部、标题底部、按钮上下缘。 */
export interface PromptRects {
  canvasTop: number;
  canvasBottom: number;
  promptTop: number;
  titleBottom: number;
  buttonTop: number;
  buttonBottom: number;
}

/**
 * 「添加节点」面板挂在按钮上的位置（Radix side + sideOffset，都相对按钮）：
 * 下方放得下 → 按钮下方；否则引导上方放得下 → 翻到整块引导上方（面板下缘 = 引导顶部 - 间隙，不盖图标与标题）；
 * 都放不下 → 仍在按钮下方、往上错开刚好放下，但面板顶不越过标题下方（再放不下就在面板里滚动）。
 */
export function addPanelPlacement(r: PromptRects, panelHeight: number): { side: "bottom" | "top"; sideOffset: number } {
  const below = r.canvasBottom - MENU_COLLISION_PADDING - (r.buttonBottom + MENU_SIDE_OFFSET);
  if (below >= panelHeight) return { side: "bottom", sideOffset: MENU_SIDE_OFFSET };
  const above = r.promptTop - MENU_SIDE_OFFSET - (r.canvasTop + MENU_COLLISION_PADDING);
  if (above >= panelHeight) return { side: "top", sideOffset: r.buttonTop - r.promptTop + MENU_SIDE_OFFSET };
  const lift = MENU_SIDE_OFFSET - (panelHeight - below);
  const underTitle = r.titleBottom + MENU_SIDE_OFFSET - r.buttonBottom;
  return { side: "bottom", sideOffset: Math.max(lift, underTitle) };
}
