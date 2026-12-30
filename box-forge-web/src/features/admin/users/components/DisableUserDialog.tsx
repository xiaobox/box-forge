import { Ban } from "lucide-react";
import type { UserAdminItem } from "../../../../lib/types";
import {
  Alert,
  Button,
  ForgeDialogBody,
  ForgeDialogClose,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
} from "../../../../shared/components/forge";

interface Props {
  open: boolean;
  user: UserAdminItem;
  isPending: boolean;
  errorMessage?: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function DisableUserDialog({
  open,
  user,
  isPending,
  errorMessage,
  onOpenChange,
  onConfirm,
}: Props) {
  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent>
        <ForgeDialogBody>
          <ForgeDialogHeader
            icon={<Ban size={20} strokeWidth={1.75} />}
            title="停用账号"
            description={
              <>
                确定要停用 <span className="font-medium text-fg">{user.display_name}</span>{" "}
                的账号吗？
              </>
            }
          />

          <ul className="mt-6 flex flex-col gap-2 text-sm text-fg-muted">
            <li>· TA 将无法登录工坊，也无法继续生成</li>
            <li>· TA 的所有 CLI token 立即作废，重新启用后也不会恢复</li>
            <li>· TA 的已有作品保留，其他成员仍可查看</li>
          </ul>

          {errorMessage && (
            <Alert role="alert" variant="error" className="mt-4">
              {errorMessage}
            </Alert>
          )}

          <ForgeDialogFooter>
            <ForgeDialogClose asChild>
              <Button type="button" variant="ghost" size="sm">
                取消
              </Button>
            </ForgeDialogClose>
            <Button
              type="button"
              onClick={onConfirm}
              disabled={isPending}
              variant="danger"
              size="sm"
              className="rounded-[10px]"
            >
              {isPending ? "停用中…" : "停用账号"}
            </Button>
          </ForgeDialogFooter>
        </ForgeDialogBody>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
