import { ImageOff } from "lucide-react";
import { useAssetPreviewStatus } from "../nodes/assetPreviewsContext";
import { NOTICE_PILL_CLASS } from "./noticeStyles";

/**
 * 素材预览这一批没取到：画布顶部一条说明 + 一个「重试」（卡片里只放安静的占位，不在每张卡片上重复）。
 * 失败期间常驻；按了重试显示「正在重新获取素材预览」；取到后消失。只读查看也显示。
 */
export function PreviewNotice() {
  const status = useAssetPreviewStatus();
  if (status.state === "ok") return null;
  if (status.state === "retrying") {
    return (
      <div data-preview-notice role="status" className={`${NOTICE_PILL_CLASS} py-1.5 pr-3.5`}>
        <span className="forge-dots text-ember-text" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        <span className="min-w-0">正在重新获取素材预览</span>
      </div>
    );
  }
  return (
    <div data-preview-notice role="status" className={NOTICE_PILL_CLASS}>
      <ImageOff size={13} strokeWidth={2} className="shrink-0 text-warning" aria-hidden />
      <span className="min-w-0">{status.message}</span>
      <button
        type="button"
        onClick={status.retry}
        className="inline-flex h-7 shrink-0 items-center rounded-full px-2.5 font-medium text-fg transition-colors duration-instant hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
      >
        重试
      </button>
    </div>
  );
}
