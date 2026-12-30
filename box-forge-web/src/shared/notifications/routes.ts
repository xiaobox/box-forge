import { canvasNodeRunPath } from "../generations/routes";
import type { Notification } from "./types";

export function notificationTargetPath(
  notification: Pick<Notification, "status" | "assetIds" | "generationId" | "kind"> & {
    canvasNodeRunId?: string | null;
  },
): string {
  const firstAssetId = notification.assetIds[0];
  if (notification.status === "succeeded" && firstAssetId) {
    return `/library?focus=${encodeURIComponent(firstAssetId)}`;
  }

  // 来自画布的失败：回到画布里那个节点（D8）。本地存着的旧通知没有这个字段，按不来自画布处理
  if (notification.canvasNodeRunId) return canvasNodeRunPath(notification.canvasNodeRunId);
  // 文本没有生成页：不来自画布的回作品库
  if (notification.kind === "text") return "/library";

  const route =
    notification.kind === "image"
      ? "/t2i"
      : notification.kind === "digital_human"
        ? "/avatar"
        : notification.kind === "audio"
          ? "/tts"
          : "/t2v";
  return `${route}?g=${encodeURIComponent(notification.generationId)}`;
}
