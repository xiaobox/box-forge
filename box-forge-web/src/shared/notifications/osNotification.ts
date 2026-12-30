import type { Notification as InAppNotification } from "./types";
import { NOTIFICATION_KIND_MEASURE_WORD, notificationSuccessTitle } from "./labels";
import { getErrorMeta } from "../../data/errorLabels";
import { notificationTargetPath } from "./routes";

type ShowOptions = {
  osEnabled: boolean;
  onClickTarget: (targetPath: string) => void;
};

/**
 * 在满足全部条件时弹一条桌面通知：
 *   1. osEnabled（用户在 panel 里开了开关）
 *   2. Notification.permission === "granted"
 *   3. document.hidden（用户不在当前 tab）
 *
 * 不满足任何一条都安静返回，调用方自己负责走 in-app 路径。
 */
export function maybeShowOsNotification(
  n: InAppNotification,
  opts: ShowOptions,
): void {
  if (!opts.osEnabled) return;
  if (typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  if (!document.hidden) return;

  const errorMeta = n.status === "failed" ? getErrorMeta(n.errorCode, n.errorMessage, n.kind) : null;
  const title = n.status === "succeeded" ? notificationSuccessTitle(n.kind) : errorMeta!.title;
  const body =
    n.status === "succeeded"
      ? `${n.modelId} · ${n.assetIds.length} ${NOTIFICATION_KIND_MEASURE_WORD[n.kind]}已就绪`
      : errorMeta!.description;

  try {
    const native = new Notification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/favicon-32.png",
      tag: n.id, // 同 id 替换而非堆叠
    });
    native.onclick = () => {
      window.focus();
      opts.onClickTarget(notificationTargetPath(n));
      native.close();
    };
  } catch {
    // OS 通知构造失败（权限被悄悄撤销 / 配额耗尽 / 系统 DND）——in-app 路径仍由调用方处理
  }
}

export async function requestOsPermission(): Promise<NotificationPermission> {
  if (typeof Notification === "undefined") return "denied";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return Notification.requestPermission();
}

export type OsNotificationCapability =
  | "unsupported" // 浏览器没有 Notification API（旧 Safari / 部分嵌入式 WebView）
  | "default" // 还没问过用户，点 toggle 会弹气泡
  | "granted" // 浏览器层已允许（OS / 专注模式仍可能拦显示，但 JS 探不到）
  | "denied"; // 浏览器层已拒绝，再点也不弹，需用户去地址栏 / 设置手动改

/**
 * 探测桌面通知当前能不能用。每次 popover 打开重读，让用户在别处改完设置回来就能看到最新状态。
 */
export function getOsNotificationCapability(): OsNotificationCapability {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}
