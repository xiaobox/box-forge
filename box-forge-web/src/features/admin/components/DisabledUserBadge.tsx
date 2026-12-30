import { Badge } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";

/** 「已停用」小标签：用户管理、使用统计个人维度、用户作品页切换器与页头共用一个样子。 */
export function DisabledUserBadge({ className }: { className?: string }) {
  return (
    <Badge variant="error" className={cx("shrink-0", className)}>
      已停用
    </Badge>
  );
}
