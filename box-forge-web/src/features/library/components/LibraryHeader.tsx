import type { ReactNode } from "react";
import { Library } from "lucide-react";

interface Props {
  /** loading 时不展示右侧统计；isLoading=true → 隐藏 totalAssets / 锻造次数。 */
  isLoading: boolean;
  totalAssets: number;
  generationCount: number;
  /** 右侧 action 区(选择 toolbar 等)。 */
  actions?: ReactNode;
}

/**
 * Library 顶部 sub-hero：左侧 box-forge Library icon + 「· library」+
 * 「我的作品」中文标题；右侧 sm 屏起展示「N 件 · 来自 M 次锻造」统计。
 */
export function LibraryHeader({ isLoading, totalAssets, generationCount, actions }: Props) {
  return (
    <div className="bg-bg/40 shadow-header-hairline backdrop-blur-sm">
      <div className="mx-auto flex max-w-[2160px] items-center gap-4 px-4 py-7 sm:px-8 xl:px-12">
        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-surface-2 text-ember-text">
          <Library size={18} strokeWidth={1.75} />
        </span>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
            · library
          </p>
          <h1 className="font-display text-xl font-bold tracking-tight text-fg">
            我的作品
          </h1>
        </div>
        {!isLoading && (
          <span className="ml-auto hidden text-xs text-fg-muted sm:inline">
            <span className="tabular text-fg">{totalAssets}</span> 件 · 来自{" "}
            <span className="tabular text-fg">{generationCount}</span> 次锻造
          </span>
        )}
        {actions && (
          <div className={"flex items-center gap-2 " + (isLoading ? "ml-auto" : "")}>
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
