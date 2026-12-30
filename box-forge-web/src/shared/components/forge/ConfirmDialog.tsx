import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { Alert } from "./Alert";
import { Button } from "./Button";
import {
  ForgeAlertDialogCancel,
  ForgeAlertDialogContent,
  ForgeAlertDialogDescription,
  ForgeAlertDialogRoot,
  ForgeAlertDialogTitle,
} from "./Dialog";
import { cx } from "./utils";

type ConfirmTone = "danger" | "warning";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 图标框配色：danger=红（删除）/ warning=黄（停用等可恢复降级）。默认 danger。 */
  tone?: ConfirmTone;
  /** 自定义图标，默认按 tone 取三角警示图标。 */
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  /** isPending 时确认按钮文案，默认「处理中…」。 */
  pendingLabel?: string;
  /** 确认按钮变体：danger=实心红 / anvil=描边（用于「改为停用」等降级动作）。默认 danger。 */
  confirmVariant?: "danger" | "anvil";
  confirmClassName?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  isPending?: boolean;
  errorMessage?: string;
  /** 关闭后焦点去哪（Radix 默认回到打开前聚焦的元素）；触发它的元素可能已不在（比如删除了那一行）时由调用方指定。 */
  onCloseAutoFocus?: (event: Event) => void;
}

const toneChip: Record<ConfirmTone, string> = {
  danger: "border-error/30 bg-error/10 text-error",
  warning: "border-warning/30 bg-warning/10 text-warning",
};

/**
 * 管理中心所有删除 / 移出操作的统一二次确认弹层（Radix AlertDialog）。
 * 视觉收口：图标框 + 标题 + 描述 + 可选后端错误条 + 取消/确认。各处仅传文案与回调，
 * 保证留白、尺寸、危险态、按钮宽度一致。
 *
 * 确认按钮刻意用普通 Button 而非 AlertDialog.Action —— Action 会在 onClick 后立即关闭，
 * 与父层「成功才关 / 失败留住显示 409」时序抢跑；由父层在 onSuccess 通过 onOpenChange(false)
 * 收尾（对齐 BatchDeleteDialog 范式）。
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  tone = "danger",
  icon,
  title,
  description,
  confirmLabel,
  pendingLabel = "处理中…",
  confirmVariant = "danger",
  confirmClassName,
  cancelLabel = "取消",
  onConfirm,
  isPending = false,
  errorMessage,
  onCloseAutoFocus,
}: Props) {
  return (
    <ForgeAlertDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeAlertDialogContent size="sm" className="p-6" onCloseAutoFocus={onCloseAutoFocus}>
        <div className="flex items-start gap-3.5">
          <div
            aria-hidden
            className={cx(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border",
              toneChip[tone],
            )}
          >
            {icon ?? <AlertTriangle size={20} strokeWidth={1.7} />}
          </div>
          <div className="min-w-0 flex-1">
            <ForgeAlertDialogTitle className="font-display text-lg font-bold leading-tight text-fg">
              {title}
            </ForgeAlertDialogTitle>
            {description && (
              <ForgeAlertDialogDescription className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                {description}
              </ForgeAlertDialogDescription>
            )}
          </div>
        </div>

        {errorMessage && (
          <Alert role="alert" variant="error" className="mt-4">
            {errorMessage}
          </Alert>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <ForgeAlertDialogCancel asChild>
            <Button type="button" disabled={isPending} variant="ghost" size="sm">
              {cancelLabel}
            </Button>
          </ForgeAlertDialogCancel>
          <Button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            variant={confirmVariant}
            size="sm"
            className={cx("min-w-[112px] justify-center rounded-[10px]", confirmClassName)}
          >
            {isPending ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </ForgeAlertDialogContent>
    </ForgeAlertDialogRoot>
  );
}
