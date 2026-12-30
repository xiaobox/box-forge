import type { DragEvent } from "react";

export function isFileDrag(event: DragEvent): boolean {
  return event.dataTransfer.types.includes("Files");
}

/**
 * 文件拖到编辑页里画布以外的地方（顶栏、只读横幅、浮层、工具栏、说明条）：只拦住浏览器「打开这个文件」
 * （会离开编辑页），不新建节点。画布已经接住的（React Flow 那层先处理）不动，其余位置显示「不能放」。
 */
export function onFilesOver(event: DragEvent) {
  if (!isFileDrag(event) || event.defaultPrevented) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "none";
}

export function onFilesDrop(event: DragEvent) {
  if (isFileDrag(event)) event.preventDefault();
}
