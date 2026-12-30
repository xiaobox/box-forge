import { Trash2, X } from "lucide-react";
import { Button } from "../../../shared/components/forge";
import { SELECTION_HARD_CAP } from "../hooks/useLibrarySelection";

interface Props {
  visible: boolean;
  selectedCount: number;
  capBlocked?: boolean;
  onDelete: () => void;
  onCancel: () => void;
}

/**
 * 选择态下底部 fixed 浮窗,显示选中数 + 删除/取消。selectedCount=0 时仍 mount 但
 * 删除按钮 disabled(免反复 mount/unmount 动画跳)。
 * 删除走 Button danger 变体(透明 + error 描边,接口约定 Destructive 规范)——
 * 红色填充会与 forge 主 CTA 抢视觉权重。
 * 选满上限时常驻提示;capBlocked(刚有一次选择被上限拒绝)时同句转 error 强调。
 */
export function FloatingActionBar({
  visible,
  selectedCount,
  capBlocked = false,
  onDelete,
  onCancel,
}: Props) {
  if (!visible) return null;
  const noneSelected = selectedCount === 0;
  const atCap = selectedCount >= SELECTION_HARD_CAP;
  return (
    <div
      role="region"
      aria-label="批量操作"
      className="fixed inset-x-0 bottom-6 z-30 mx-auto flex w-fit items-center gap-3 rounded-full border border-fg-subtle/30 bg-bg/95 px-4 py-2.5 shadow-elev-3 backdrop-blur-xl"
    >
      <span className="text-xs font-medium text-fg" aria-live="polite">
        已选 <span className="text-ember-text">{selectedCount}</span> 个
      </span>
      {atCap && (
        <span
          role="status"
          className={
            "text-2xs " +
            (capBlocked ? "font-medium text-error" : "text-fg-subtle")
          }
        >
          已达单次上限 {SELECTION_HARD_CAP} 个
        </span>
      )}
      <Button
        variant="danger"
        size="sm"
        onClick={onDelete}
        disabled={noneSelected}
        className="rounded-full"
        iconLeft={<Trash2 size={12} strokeWidth={2} />}
      >
        永久删除
      </Button>
      <button
        type="button"
        onClick={onCancel}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-2xs font-medium text-fg-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:underline"
      >
        <X size={11} strokeWidth={1.85} />
        取消
      </button>
    </div>
  );
}
