import { UserCog } from "lucide-react";
import { useEffect, useState } from "react";
import type { RoleUpdateInput, UserAdminItem, UserRole } from "../../../../lib/types";
import {
  Alert,
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  ForgeDialogBody,
  ForgeDialogClose,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../../shared/components/forge";
import { ROLE_LABEL } from "../roleBadge";

interface Props {
  open: boolean;
  user: UserAdminItem;
  isSelf: boolean;
  isPending: boolean;
  errorMessage?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: RoleUpdateInput) => void;
}

const ROLE_ORDER: UserRole[] = ["member", "team_admin", "system_admin"];

export function ChangeRoleDialog({
  open,
  user,
  isSelf,
  isPending,
  errorMessage,
  onOpenChange,
  onSubmit,
}: Props) {
  const [role, setRole] = useState<UserRole>(user.role);

  useEffect(() => {
    if (open) setRole(user.role);
  }, [open, user]);

  const changed = role !== user.role;
  // 团队管理员的管辖范围 = TA 所在的一级团队（后端自动取）。还在无团队池时无从取得，
  // 先挡住并提示去「改团队」分配（后端 ADR-6 也会兜底拦截）。
  const needsTeam = role === "team_admin" && !user.primary_team;
  const disabled = isSelf || isPending || !changed || needsTeam;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    onSubmit({ role });
  }

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent>
        <ForgeDialogBody>
          <ForgeDialogHeader
            icon={<UserCog size={20} strokeWidth={1.75} />}
            title="调整角色"
            description={
              <>
                <span className="font-medium text-fg">{user.display_name}</span> 的平台角色
              </>
            }
          />

          <form onSubmit={handleSubmit} className="mt-6" noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="user-role">角色</FieldLabel>
                <Select
                  value={role}
                  onValueChange={(next) => setRole(next as UserRole)}
                  disabled={isSelf}
                >
                  <SelectTrigger id="user-role" aria-label="角色" className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_ORDER.map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {role === "team_admin" && (
                  <FieldDescription>
                    团队管理员将管理 TA 所在的一级团队，无需另选；调整管辖范围请用「改团队」。
                  </FieldDescription>
                )}
              </Field>

              {needsTeam && (
                <Alert role="alert" variant="warning">
                  {user.display_name} 还没有团队，请先用「改团队」分配一级团队，再设为团队管理员。
                </Alert>
              )}

              {isSelf && (
                <Alert role="alert" variant="neutral">
                  不能修改自己的角色，请让另一位系统管理员代为操作。
                </Alert>
              )}

              {errorMessage && (
                <Alert role="alert" variant="error">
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
                  type="submit"
                  disabled={disabled}
                  variant="forge"
                  size="sm"
                  className="rounded-[10px]"
                >
                  {isPending ? "保存中…" : "保存"}
                </Button>
              </ForgeDialogFooter>
            </FieldGroup>
          </form>
        </ForgeDialogBody>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
