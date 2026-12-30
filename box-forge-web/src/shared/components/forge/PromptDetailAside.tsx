import type { ReactNode } from "react";

interface Props {
  /** lg: max-h class to cap aside height — required for scroll to trigger.
   *  外层 grid auto-rows 不约束 row 高度,aside 不显式 max-h 时 flex-1 +
   *  overflow-y-auto 不会触发。
   *  e.g. "lg:max-h-[calc(88vh-3rem)]" / "lg:max-h-[calc(90vh-2rem)]". */
  maxHeightClass: string;
  /** ① 顶部 header. caller 自行加 shrink-0 / margin / 内部布局. */
  header: ReactNode;
  /** ② prompt label 行(可含 copy 按钮). caller 自行加 shrink-0 / margin. */
  promptLabel: ReactNode;
  /** ③ prompt body —— component 强制套 scroll container,确保 textContent
   *  只含 prompt(layout test 锁定 scrollContainer.textContent === prompt). */
  promptBody: ReactNode;
  /** 给 scroll container 加额外样式(margin / bg / border / rounded). */
  promptBodyClassName?: string;
  /** ④ scroll body 与 footer 之间的固定 section(params / brand line 等).
   *  caller 自行包 shrink-0 + 内部排版. */
  beforeFooter?: ReactNode;
  /** ⑤ 最底 action footer. caller 自行加 shrink-0. */
  footer: ReactNode;
}

/**
 * Library AssetPreviewModal 和 Discover DiscoverLightbox 的 aside 共享布局。
 *
 * 布局包含五个区域。
 *   ① header / ② promptLabel / ③ promptBody (唯一 scroll 区) /
 *   ④ beforeFooter (可选) / ⑤ footer
 *
 * 不变量(测试锁约束):
 * - aside 有 `flex min-h-0 flex-col` + caller 传入的 lg:max-h cap
 * - scroll container 有 `min-h-0 flex-1 overflow-y-auto`,textContent 只含 prompt
 * - aside 自身也允许滚动:矮屏下 prompt body 有最小可读高度时,
 *   固定 section 不会反向把 prompt 压成一行
 *
 * 不强制 wrap caller children 加 shrink-0:caller 自己控制 margin / 内部排版.
 */
export function PromptDetailAside({
  maxHeightClass,
  header,
  promptLabel,
  promptBody,
  promptBodyClassName,
  beforeFooter,
  footer,
}: Props) {
  const scrollClass = [
    "min-h-0 flex-1 overflow-y-auto",
    promptBodyClassName,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <aside className={`flex min-h-0 flex-col overflow-y-auto overscroll-contain ${maxHeightClass}`}>
      {header}
      {promptLabel}
      <div className={scrollClass}>{promptBody}</div>
      {beforeFooter}
      {footer}
    </aside>
  );
}
