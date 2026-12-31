import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Bell } from "lucide-react";
import { useNotificationStore } from "./store";
import { NotificationItem } from "./NotificationItem";
import {
  getOsNotificationCapability,
  requestOsPermission,
  type OsNotificationCapability,
} from "./osNotification";

const CAPABILITY_HINT: Partial<Record<OsNotificationCapability, string>> = {
  denied: "浏览器已拒绝。请在地址栏权限菜单改为「允许」后刷新页面。",
  unsupported: "当前浏览器不支持桌面通知。",
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [capability, setCapability] = useState<OsNotificationCapability>(
    getOsNotificationCapability,
  );
  const items = useNotificationStore((s) => s.items);
  const osEnabled = useNotificationStore((s) => s.osEnabled);
  const setOsEnabled = useNotificationStore((s) => s.setOsEnabled);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const clear = useNotificationStore((s) => s.clear);

  const unreadCount = items.filter((n) => !n.read).length;
  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  // 弹层打开重读 capability：用户可能刚去地址栏 / 系统设置改过。
  // 顺手同步 osEnabled —— 权限被撤销时开关不该卡在 on，否则 maybeShowOsNotification 永远静默失败。
  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      const fresh = getOsNotificationCapability();
      setCapability(fresh);
      if (fresh !== "granted" && osEnabled) setOsEnabled(false);
    }
  }

  const toggleDisabled =
    capability === "unsupported" || capability === "denied";
  const hint = CAPABILITY_HINT[capability];

  async function handleToggleOs(next: boolean) {
    // 点的瞬间再探一次：用户可能刚在地址栏放开权限就回来点。
    const fresh = getOsNotificationCapability();
    setCapability(fresh);

    if (!next) {
      setOsEnabled(false);
      return;
    }
    if (fresh === "unsupported" || fresh === "denied") {
      // 提示文案已经解释了原因，这里静默 noop。
      setOsEnabled(false);
      return;
    }
    const r = await requestOsPermission();
    setCapability(getOsNotificationCapability());
    setOsEnabled(r === "granted");
  }

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="通知"
          className="relative flex h-9 w-9 items-center justify-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          <Bell size={18} strokeWidth={1.75} />
          {unreadCount > 0 && (
            <span
              data-testid="notification-unread-badge"
              className="absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ember-500 px-1 text-[10px] font-semibold text-fg-on-ember"
            >
              {badgeText}
            </span>
          )}
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-lg bg-surface p-1.5 shadow-elev-3"
        >
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <span className="text-2xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">
              通知
            </span>
            <div className="flex items-center gap-0.5 text-2xs">
              <button
                type="button"
                onClick={markAllRead}
                className="rounded px-2 py-1 text-fg-subtle transition-colors duration-instant hover:bg-surface-2 hover:text-fg-muted"
              >
                全部已读
              </button>
              <button
                type="button"
                onClick={clear}
                className="rounded px-2 py-1 text-fg-subtle transition-colors duration-instant hover:bg-surface-2 hover:text-fg-muted"
              >
                清空
              </button>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={osEnabled}
            aria-disabled={toggleDisabled || undefined}
            onClick={() => handleToggleOs(!osEnabled)}
            data-testid="os-notification-toggle"
            className={`mb-0.5 flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm transition-colors duration-instant ${
              toggleDisabled
                ? "cursor-not-allowed opacity-60"
                : "hover:bg-surface-2"
            }`}
          >
            <span className="text-fg-muted">桌面通知</span>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-instant ${
                osEnabled ? "bg-ember-500" : "bg-surface-3"
              }`}
            >
              <span
                aria-hidden
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-instant ${
                  osEnabled ? "translate-x-[18px]" : "translate-x-1"
                }`}
              />
            </span>
          </button>
          {hint && (
            <p
              data-testid="os-notification-hint"
              className="mx-2.5 mb-1.5 -mt-0.5 text-2xs leading-snug text-fg-subtle"
            >
              {hint}
            </p>
          )}

          <div className="max-h-[480px] overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-2.5 py-10 text-center text-sm text-fg-subtle">
                还没有通知
              </div>
            ) : (
              items.map((n) => (
                <NotificationItem
                  key={n.id}
                  n={n}
                  onAfterAction={() => setOpen(false)}
                />
              ))
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
