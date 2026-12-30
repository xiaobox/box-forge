import { TOOLBAR_CLEARANCE } from "./initialViewport";

export const INSPECTOR_WIDTH = 360;
const GAP = 12;
const MARGIN = 12;
/** 浮层放在节点左侧时，与左侧悬浮工具栏之间至少留这么多。 */
const TOOLBAR_GAP = 8;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Placement {
  left: number;
  top: number;
  side: "right" | "left" | "overlay";
}

export interface Insets {
  left?: number;
}

/** 浮层不压住的左边区域：能改的画布左边有悬浮工具栏，只读查看只留 12 的边。 */
export function inspectorInsets(readonly: boolean): Insets {
  return readonly ? {} : { left: TOOLBAR_CLEARANCE + TOOLBAR_GAP };
}

/**
 * 就近浮层定位（spec §9.4）：优先节点右侧，放不下放左侧，都放不下贴在视口内；纵向收进视口。
 * insets.left：画布左边被悬浮工具栏占着的宽度，浮层不压住它（默认只留 12 的边）。
 */
export function placeInspector(
  node: Box,
  pane: { width: number; height: number },
  panel: { width: number; height: number },
  insets: Insets = {},
): Placement {
  const leftEdge = insets.left ?? MARGIN;
  const top = Math.min(Math.max(node.top, MARGIN), Math.max(MARGIN, pane.height - MARGIN - panel.height));
  const right = node.left + node.width + GAP;
  if (right + panel.width <= pane.width - MARGIN) return { left: right, top, side: "right" };
  const left = node.left - GAP - panel.width;
  if (left >= leftEdge) return { left, top, side: "left" };
  return { left: Math.max(leftEdge, pane.width - MARGIN - panel.width), top, side: "overlay" };
}

/**
 * 浮层打开那一刻视口要横向平移多少（屏幕像素，正数向右）才能让出节点：
 * - 节点大半在视口外（新建时被挤到外面）：先移进来；放得下浮层时停在右侧刚好放得下的位置，否则只移到看得见。
 * - 节点在视口里：右侧或左侧放得下不平移；都放不下时平移到「节点右边缘 + 间隔 + 浮层」刚好收进视口，
 *   节点左边缘不压住工具栏让出的区域；节点本身太宽、怎么移都放不下时不平移（浮层叠在节点上）。
 * 返回 null = 不平移。
 */
export function panToFitInspector(
  node: Box,
  pane: { width: number; height: number },
  panelWidth: number,
  insets: Insets = {},
): number | null {
  const leftEdge = insets.left ?? MARGIN;
  const rightEdge = pane.width - MARGIN;
  const need = node.width + GAP + panelWidth;
  const fits = need <= rightEdge - leftEdge;
  const visible = Math.min(node.left + node.width, rightEdge) - Math.max(node.left, leftEdge);
  if (visible < node.width / 2) {
    if (node.left < leftEdge) return leftEdge - node.left;
    return rightEdge - node.left - (fits ? need : node.width);
  }
  if (node.left + need <= rightEdge) return null;
  if (node.left - GAP - panelWidth >= leftEdge) return null;
  return fits ? rightEdge - node.left - need : null;
}

/** 纵向：节点大半在视口上方或下方时移进来（比视口还高的顶边对齐）；返回 null = 不平移。 */
function panToShowVertically(node: Box, paneHeight: number): number | null {
  const bottomEdge = paneHeight - MARGIN;
  const visible = Math.min(node.top + node.height, bottomEdge) - Math.max(node.top, MARGIN);
  if (visible >= Math.min(node.height, bottomEdge - MARGIN) / 2) return null;
  if (node.top < MARGIN || node.height > bottomEdge - MARGIN) return MARGIN - node.top;
  return bottomEdge - node.top - node.height;
}

/** 浮层打开那一刻视口要平移的量（横向按 panToFitInspector，纵向把看不见的节点移进来）；不用平移时返回 null。 */
export function inspectorPan(
  node: Box,
  pane: { width: number; height: number },
  panelWidth: number,
  insets: Insets = {},
): { x: number; y: number } | null {
  const x = panToFitInspector(node, pane, panelWidth, insets);
  const y = panToShowVertically(node, pane.height);
  return x === null && y === null ? null : { x: x ?? 0, y: y ?? 0 };
}
