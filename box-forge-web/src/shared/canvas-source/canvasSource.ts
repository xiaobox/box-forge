import type { CanvasRef } from "../../lib/types";

export function canvasSourceText(source: CanvasRef): string {
  return `来自画布：${source.canvas_title} · ${source.node_name}`;
}

const REASON: Readonly<Record<NonNullable<CanvasRef["unavailable_reason"]>, string>> = {
  no_access: "这张画布只有作者本人能打开",
  canvas_deleted: "这张画布已经删除了",
  node_deleted: "这个节点已经不在画布上了",
};

/** 管理员（canvas_admin）看到的 no_access：画布不在自己的只读查看范围内（第 4 批 E8）。 */
const ADMIN_NO_ACCESS = "这张画布不在你的查看范围内";

export function canvasUnavailableText(reason: CanvasRef["unavailable_reason"], viewerIsAdmin = false): string | null {
  if (!reason) return null;
  if (reason === "no_access" && viewerIsAdmin) return ADMIN_NO_ACCESS;
  return REASON[reason];
}
