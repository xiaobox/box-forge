import { Trash2 } from "lucide-react";
import { ConfirmDialog } from "../../../../shared/components/forge";

type Tier = "primary" | "secondary";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tier: Tier;
  teamName: string;
  onConfirm: () => void;
  isPending: boolean;
  errorMessage?: string;
}

const TIER_LABEL: Record<Tier, string> = {
  primary: "一级团队",
  secondary: "二级团队",
};

/**
 * 删团队二次确认。删团队是结构性操作，需显式确认；前置校验在后端，前端按钮已 disabled 兜底。
 * 视觉收口到共享 ConfirmDialog（与删项目 / 移出成员同一外壳）。
 */
export function DeleteTeamConfirmDialog({
  open,
  onOpenChange,
  tier,
  teamName,
  onConfirm,
  isPending,
  errorMessage,
}: Props) {
  const label = TIER_LABEL[tier];
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={<Trash2 size={20} strokeWidth={1.7} />}
      title={`删除${label}「${teamName}」？`}
      description={
        <>
          删除后无法恢复。
          {tier === "primary"
            ? "请确认其下的二级团队与成员已全部清空。"
            : "请确认其下的成员已全部移出。"}
        </>
      }
      confirmLabel="确认删除"
      pendingLabel="删除中…"
      onConfirm={onConfirm}
      isPending={isPending}
      errorMessage={errorMessage}
    />
  );
}
