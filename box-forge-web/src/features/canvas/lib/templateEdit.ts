import type { CanvasNodeOf, CanvasOp } from "../types";

/** 模版编辑器里移除上传 / 资源库节点的示例素材（E7：只能移除）：整份写回 data，保留媒体类型（原有连线照常，spec §7.3）。 */
export function clearExampleInputOp(nodeId: string, node: CanvasNodeOf<"upload"> | CanvasNodeOf<"library">): CanvasOp {
  const value =
    node.type === "upload"
      ? { asset_id: null, media: node.data.media }
      : { asset_id: null, media: node.data.media, from_kind: null };
  return { op: "set", path: ["nodes", nodeId, "data"], value };
}
