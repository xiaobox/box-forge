import type { CanvasThumbnail, CanvasThumbNode } from "../types";

export interface ThumbLayout {
  viewBox: string;
  nodes: CanvasThumbNode[];
  paths: string[];
}

/**
 * 首页卡片的流程缩略图（spec §9.2「由节点与连线实时绘制，前端 SVG 渲染，不截图」）。
 * `minSize`：内容不够这么大时，以内容为中心放大 viewBox——只有一两个节点的画布不会被放大成铺满卡片的色块。
 */
export function thumbnailLayout(
  thumb: CanvasThumbnail,
  pad = 24,
  minSize?: { width: number; height: number },
): ThumbLayout | null {
  if (thumb.nodes.length === 0) return null;
  const minX = Math.min(...thumb.nodes.map((n) => n.x));
  const minY = Math.min(...thumb.nodes.map((n) => n.y));
  const maxX = Math.max(...thumb.nodes.map((n) => n.x + n.w));
  const maxY = Math.max(...thumb.nodes.map((n) => n.y + n.h));
  const paths = thumb.edges.flatMap(([from, to]) => {
    const a = thumb.nodes[from];
    const b = thumb.nodes[to];
    if (!a || !b) return [];
    const sx = a.x + a.w;
    const sy = a.y + a.h / 2;
    const tx = b.x;
    const ty = b.y + b.h / 2;
    const dx = Math.max(40, Math.abs(tx - sx) / 2);
    return [`M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`];
  });
  let x = minX - pad;
  let y = minY - pad;
  let width = maxX - minX + pad * 2;
  let height = maxY - minY + pad * 2;
  if (minSize && width < minSize.width) {
    x -= (minSize.width - width) / 2;
    width = minSize.width;
  }
  if (minSize && height < minSize.height) {
    y -= (minSize.height - height) / 2;
    height = minSize.height;
  }
  return { viewBox: `${x} ${y} ${width} ${height}`, nodes: thumb.nodes, paths };
}
