import type { ReactNode } from "react";
import { Button } from "../../../shared/components/forge";

/** 用户管理原有页脚；游标列表也使用相同范围与上一页／下一页按钮。 */
export function AdminPagination({ range, canPrev, canNext, disabled = false, onPrev, onNext, className = "mt-5" }: {
  range: ReactNode;
  canPrev: boolean;
  canNext: boolean;
  disabled?: boolean;
  onPrev: () => void;
  onNext: () => void;
  className?: string;
}) {
  return <div className={`${className} flex min-w-0 flex-wrap items-center justify-between gap-3 text-sm text-fg-muted`}>
    <span className="tabular-nums">{range}</span>
    <div className="flex shrink-0 items-center gap-2">
      <Button type="button" disabled={disabled || !canPrev} onClick={onPrev} variant="anvil" size="sm">上一页</Button>
      <Button type="button" disabled={disabled || !canNext} onClick={onNext} variant="anvil" size="sm">下一页</Button>
    </div>
  </div>;
}
