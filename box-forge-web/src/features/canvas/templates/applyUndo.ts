import { applyCanvasOps } from "../lib/canvasOps";
import { deleteElementsOps } from "../lib/opBuilders";
import type { CanvasOp } from "../types";

/**
 * 应用模版那一笔的逆操作（C50）：应用只发生在空白画布上，落下之后的画布就是「空文档依次落下这些写入」；
 * 逆操作按删除选中的同一套（解绑引用 → 删连线 → 删节点，每一条单独都过得了服务端校验），按用户写入提交。
 */
export function templateUndoOps(ops: CanvasOp[]): CanvasOp[] {
  const applied = applyCanvasOps({ nodes: {}, edges: {} }, ops).snapshot;
  return deleteElementsOps(applied, Object.keys(applied.nodes), []);
}
