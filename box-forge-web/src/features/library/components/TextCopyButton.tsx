import { AlertCircle, Check, Copy } from "lucide-react";
import { useCopyAssetText, type CopyState } from "../hooks/useAssetText";

/** 按钮只有图标，名称与 title 同步说清楚当前状态。 */
const COPY_LABELS: Record<CopyState, string> = {
  idle: "复制全文",
  copying: "正在复制全文",
  copied: "已复制全文",
  error: "复制失败，再试一次",
};

/**
 * 文本卡右上的「复制全文」快捷按钮。单独成组件，复制状态与预取只挂在文本卡上，
 * 图片 / 视频 / 语音卡不常驻这份空闲 hook。
 */
export function TextCopyButton({ assetId }: { assetId: string }) {
  const { copy, prefetch, state } = useCopyAssetText(assetId);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void copy();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      // 预取全文：点击时命中缓存即同步写入剪贴板（Safari 要求在手势内写入）。
      onPointerEnter={prefetch}
      onFocus={prefetch}
      // 进行中不用 disabled（会让键盘焦点丢失），重复点击由 hook 直接忽略。
      aria-busy={state === "copying"}
      aria-label={COPY_LABELS[state]}
      title={COPY_LABELS[state]}
      className={
        "inline-flex h-6 w-6 items-center justify-center rounded-full border border-transparent bg-bg/60 text-fg-muted backdrop-blur-md transition-[background,color,opacity] duration-instant ease-move hover:bg-surface-3 hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 group-hover:opacity-100 " +
        (state === "idle" ? "opacity-0" : "opacity-100") +
        (state === "copying" ? " cursor-progress" : "")
      }
    >
      {state === "copying" ? (
        <span className="forge-dots scale-75" aria-hidden>
          <span />
          <span />
          <span />
        </span>
      ) : state === "copied" ? (
        <Check size={11} strokeWidth={2} className="text-success" />
      ) : state === "error" ? (
        <AlertCircle size={11} strokeWidth={1.85} className="text-error" />
      ) : (
        <Copy size={11} strokeWidth={1.85} />
      )}
    </button>
  );
}
