import type { Viewport } from "@xyflow/react";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Size {
  width: number;
  height: number;
}

const PADDING = 48;
/**
 * 可编辑画布左侧悬浮工具栏占去的宽度（CanvasToolbar：距左 16 + 自身约 50），定视角、「看全图」时当作左侧内边距，
 * 内容不落到工具栏下面。只读查看没有工具栏，传 0。
 */
export const TOOLBAR_CLEARANCE = 68;
/** 右下角缩略图的尺寸（画布里的 MiniMap 按这个尺寸画，与 React Flow 默认一致）。 */
export const MINIMAP_SIZE: Size = { width: 200, height: 150 };
/** React Flow 面板离画布边 16、缩略图 1px 边框，再留 12 的空隙：内容收在这个角之外，不压到缩略图下面。 */
const PANEL_MARGIN = 16;
const MINIMAP_BORDER = 1;
const MINIMAP_GAP = 12;
export const MINIMAP_CLEARANCE: Size = {
  width: PANEL_MARGIN + MINIMAP_SIZE.width + 2 * MINIMAP_BORDER + MINIMAP_GAP,
  height: PANEL_MARGIN + MINIMAP_SIZE.height + 2 * MINIMAP_BORDER + MINIMAP_GAP,
};
/** 整张蓝图缩到这以下，卡片里的字就看不清了（12px 的字剩 9px）。 */
const MIN_FIT_ZOOM = 0.75;
/** 放不下时铺开用的缩放：卡片文字约 11px，够读。 */
const READABLE_ZOOM = 0.9;
const MAX_INITIAL_ZOOM = 1;

function fitZoom(bounds: Rect, pane: Size, insets: Insets): number {
  const width = pane.width - insets.left - insets.right;
  const height = pane.height - insets.top - insets.bottom;
  if (width <= 0 || height <= 0) return 0;
  return Math.min(width / bounds.width, height / bounds.height, MAX_INITIAL_ZOOM);
}

/**
 * 定视角与「看全图」的四边留白：四边 48，左边再让出悬浮工具栏。右下角有缩略图时，与工具栏同一个办法：
 * 右边或底边的留白放大到缩略图占的角（`corner`），内容要么收在它左边、要么收在它上面——选缩放更大的那种
 * （一样大时收到上面，挪得少）。窗口太窄太矮、哪种都放不下时不让（至少还看得到内容）。
 */
export function viewportInsets(bounds: Rect, pane: Size, leftInset = 0, corner: Size | null = null): Insets {
  const base: Insets = { top: PADDING, right: PADDING, bottom: PADDING, left: leftInset + PADDING };
  if (!corner || bounds.width <= 0 || bounds.height <= 0) return base;
  const beside: Insets = { ...base, right: Math.max(base.right, corner.width) };
  const above: Insets = { ...base, bottom: Math.max(base.bottom, corner.height) };
  const besideZoom = fitZoom(bounds, pane, beside);
  const aboveZoom = fitZoom(bounds, pane, above);
  if (besideZoom <= 0 && aboveZoom <= 0) return base;
  return besideZoom > aboveZoom ? beside : above;
}

/**
 * 打开画布时的视角。整张蓝图缩到还看得清就全图居中；再宽就不硬塞（硬塞的话字只剩几个像素，
 * 看起来像一张点不动的图），按可读的缩放从最左边开始铺，后面的部分拖动或点小地图看。
 * `corner` 是右下角缩略图占的角（空画布不放缩略图时传 null）：全图居中时按 viewportInsets 让开；
 * 从左边铺开时同样比较两种放法、取缩放更大的——让出底边（内容伸出右边，整体落在缩略图上面），
 * 或整张收在缩略图左边（底边不让；矮窗口里的多排模版这样缩得少，例如预览弹窗）。
 */
export function initialViewport(bounds: Rect, pane: Size, leftInset = 0, corner: Size | null = null): Viewport {
  if (pane.width - leftInset <= 0 || pane.height <= 0 || bounds.width <= 0 || bounds.height <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }
  const insets = viewportInsets(bounds, pane, leftInset, corner);
  const width = pane.width - insets.left - insets.right;
  const height = pane.height - insets.top - insets.bottom;
  const fit = Math.min(width / bounds.width, height / bounds.height);
  if (fit >= MIN_FIT_ZOOM) {
    return centered(bounds, insets, width, height, Math.min(fit, MAX_INITIAL_ZOOM));
  }
  const spread: Insets = { top: PADDING, right: PADDING, bottom: corner ? corner.height : PADDING, left: leftInset + PADDING };
  const spreadHeight = pane.height - spread.top - spread.bottom;
  // 窗口矮到连缩略图上面都放不下：退回四边 48
  const rows = spreadHeight > 0 ? spread : { ...spread, bottom: PADDING };
  const rowsHeight = pane.height - rows.top - rows.bottom;
  const zoom = Math.min(READABLE_ZOOM, rowsHeight / bounds.height);
  if (corner) {
    const beside: Insets = { ...rows, right: Math.max(PADDING, corner.width), bottom: PADDING };
    const besideWidth = pane.width - beside.left - beside.right;
    const besideHeight = pane.height - beside.top - beside.bottom;
    const besideZoom = Math.min(READABLE_ZOOM, besideWidth / bounds.width, besideHeight / bounds.height);
    if (besideWidth > 0 && besideHeight > 0 && besideZoom > zoom) {
      return centered(bounds, beside, besideWidth, besideHeight, besideZoom);
    }
  }
  return {
    x: rows.left - bounds.x * zoom,
    y: rows.top + (rowsHeight - bounds.height * zoom) / 2 - bounds.y * zoom,
    zoom,
  };
}

function centered(bounds: Rect, insets: Insets, width: number, height: number, zoom: number): Viewport {
  return {
    x: insets.left + (width - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: insets.top + (height - bounds.height * zoom) / 2 - bounds.y * zoom,
    zoom,
  };
}

type Px = `${number}px`;

/** 「看全图」四边留白（React Flow fitView 的 padding），取自 viewportInsets。 */
export function fitViewPadding(insets: Insets): Record<"top" | "right" | "bottom" | "left", Px> {
  return {
    top: `${insets.top}px`,
    right: `${insets.right}px`,
    bottom: `${insets.bottom}px`,
    left: `${insets.left}px`,
  };
}
