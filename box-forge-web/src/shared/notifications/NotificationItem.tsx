import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Copy } from "lucide-react";
import type { Notification } from "./types";
import { useNotificationStore } from "./store";
import { getErrorMeta } from "../../data/errorLabels";
import { NOTIFICATION_KIND_MEASURE_WORD, notificationSuccessTitle } from "./labels";
import { notificationTargetPath } from "./routes";

function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "刚刚";
  if (ms < 3600_000) return `${Math.floor(ms / 60_000)} 分钟前`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3600_000)} 小时前`;
  if (ms < 7 * 86_400_000) return `${Math.floor(ms / 86_400_000)} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}

export function NotificationItem({
  n,
  onAfterAction,
}: {
  n: Notification;
  onAfterAction?: () => void;
}) {
  const navigate = useNavigate();
  const markRead = useNotificationStore((s) => s.markRead);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const isSucceeded = n.status === "succeeded";
  const errorMeta = isSucceeded ? null : getErrorMeta(n.errorCode, n.errorMessage, n.kind);
  const title = isSucceeded ? notificationSuccessTitle(n.kind) : errorMeta!.title;
  const subtitle = isSucceeded
    ? `${n.modelId} · ${n.assetIds.length} ${NOTIFICATION_KIND_MEASURE_WORD[n.kind]}`
    : errorMeta!.description;

  function handleView() {
    markRead(n.id);
    navigate(notificationTargetPath(n));
    onAfterAction?.();
  }

  function handleToggleExpand() {
    if (!n.read) markRead(n.id);
    setExpanded((x) => !x);
  }

  function handleCopyError() {
    if (!n.errorMessage) return;
    navigator.clipboard.writeText(n.errorMessage).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  }

  return (
    <div
      className={`rounded-md px-2.5 py-2.5 transition-colors duration-instant hover:bg-surface-2 ${
        n.read ? "opacity-55" : ""
      }`}
      data-testid="notification-item"
      data-read={n.read}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
            n.read ? "bg-fg-subtle/40" : "bg-ember-500"
          }`}
        />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-fg">{title}</div>
          <div className="mt-0.5 line-clamp-2 text-xs text-fg-muted">{subtitle}</div>
          <div className="mt-0.5 text-2xs text-fg-subtle">
            {formatRelative(n.completedAt)}
          </div>
        </div>
        {isSucceeded ? (
          <button
            type="button"
            onClick={handleView}
            className="shrink-0 rounded-md bg-ember-500/[0.12] px-2.5 py-1 text-xs font-medium text-ember-text transition-colors duration-instant hover:bg-ember-500/20"
          >
            查看
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleView}
              className="rounded-md bg-ember-500/[0.12] px-2.5 py-1 text-xs font-medium text-ember-text transition-colors duration-instant hover:bg-ember-500/20"
            >
              查看任务
            </button>
            <button
              type="button"
              onClick={handleToggleExpand}
              aria-expanded={expanded}
              className="rounded-md border border-border/60 bg-surface-2/60 px-2.5 py-1 text-xs font-medium text-fg-muted transition-colors duration-instant hover:bg-surface-3 hover:text-fg"
            >
              {expanded ? "收起" : "详情"}
            </button>
          </div>
        )}
      </div>

      {!isSucceeded && expanded && n.errorMessage && (
        <div className="mt-2.5 ml-5 rounded-md border border-border/40 bg-bg/40 p-2.5">
          <p className="break-all font-mono text-[10px] leading-relaxed text-fg-muted">
            {n.errorMessage}
          </p>
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={handleCopyError}
              className="inline-flex items-center gap-1 rounded text-2xs text-fg-subtle transition-colors duration-instant hover:text-fg"
            >
              {copied ? (
                <>
                  <Check size={10} strokeWidth={2} className="text-success" />
                  已复制
                </>
              ) : (
                <>
                  <Copy size={10} strokeWidth={1.75} />
                  复制错误摘要
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
