import { AlertTriangle, Archive } from "lucide-react";
import { ConfirmDialog } from "../../../shared/components/forge";

interface Props {
  open: boolean;
  projectName: string;
  usageCount: number;
  isPending?: boolean;
  errorMessage?: string;
  onOpenChange: (open: boolean) => void;
  onDisable: () => void;
  onDelete: () => void;
}

/**
 * 删项目二次确认。被作品引用时不可删（破坏历史归因）→ 降级为「改为停用」（warning 态）；
 * 未被引用 → 可永久删除（danger 态）。视觉收口到共享 ConfirmDialog。
 */
export function DeleteProjectDialog({
  open,
  projectName,
  usageCount,
  isPending = false,
  errorMessage,
  onOpenChange,
  onDisable,
  onDelete,
}: Props) {
  const referenced = usageCount > 0;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone={referenced ? "warning" : "danger"}
      icon={
        referenced ? (
          <Archive size={20} strokeWidth={1.75} />
        ) : (
          <AlertTriangle size={20} strokeWidth={1.75} />
        )
      }
      title={referenced ? `「${projectName}」无法删除` : `删除「${projectName}」？`}
      description={
        referenced
          ? `该项目已被 ${usageCount} 个作品使用，删除会破坏历史归因。可改为停用——历史作品仍保留该项目标签，但不再出现在新建选项里。`
          : "该项目尚未被任何作品引用，可永久删除。此操作不可撤销。"
      }
      confirmLabel={referenced ? "改为停用" : "确认删除"}
      pendingLabel={referenced ? "停用中…" : "删除中…"}
      confirmVariant={referenced ? "anvil" : "danger"}
      confirmClassName={
        referenced ? "border-warning/30 text-warning hover:bg-warning/10" : undefined
      }
      onConfirm={referenced ? onDisable : onDelete}
      isPending={isPending}
      errorMessage={errorMessage}
    />
  );
}
