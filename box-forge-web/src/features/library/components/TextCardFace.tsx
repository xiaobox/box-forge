import type { ReactNode } from "react";
import { toPlainText } from "../lib/lightMarkdown";

/**
 * 作品卡片的文本面：摘要正文（去掉 Markdown 标记）+ 底部渐隐，下方接归属与字数。纯展示。
 * 角标在同一纵向流里，正文区总是止于角标上沿，长摘要不会被压住。
 * 只有正文区对读屏隐藏（摘要是截断的片段，卡片名称里已带字数）；角标区照常可读。
 */
export function TextCardFace({ excerpt, footer }: { excerpt: string; footer?: ReactNode }) {
  return (
    <div
      data-testid="text-card-face"
      className="flex h-full w-full flex-col overflow-hidden rounded-[inherit] bg-surface-2 px-4 pb-2.5 pt-11 transition-transform duration-medium ease-enter group-hover:scale-[1.02]"
    >
      <div
        aria-hidden
        data-testid="text-card-body"
        className="relative min-h-0 flex-1 overflow-hidden"
      >
        <p
          data-testid="text-card-excerpt"
          className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg"
        >
          {toPlainText(excerpt)}
        </p>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-surface-2 to-transparent" />
      </div>
      {footer ? <div className="-mx-1.5 mt-2 shrink-0">{footer}</div> : null}
    </div>
  );
}
