import { Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  ForgeDialogBody,
  ForgeDialogClose,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
  Input,
} from "../../../../shared/components/forge";

type TeamTier = "primary" | "secondary";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tier: TeamTier;
  currentName: string;
  primaryTeamName?: string;
  onSubmit: (name: string) => void;
  isPending: boolean;
  errorMessage?: string;
}

const NAME_MAX = 64;

export function RenameTeamDialog({
  open,
  onOpenChange,
  tier,
  currentName,
  primaryTeamName,
  onSubmit,
  isPending,
  errorMessage,
}: Props) {
  const [name, setName] = useState(currentName);

  useEffect(() => {
    if (open) setName(currentName);
  }, [currentName, open]);

  const trimmed = name.trim();
  const changed = trimmed !== currentName;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed || !changed || isPending) return;
    onSubmit(trimmed);
  }

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent>
        <ForgeDialogBody>
          <ForgeDialogHeader
            icon={<Pencil size={20} strokeWidth={1.75} />}
            title={tier === "primary" ? "重命名一级团队" : "重命名二级团队"}
            description={
              tier === "secondary" && primaryTeamName ? (
                <>
                  归属于 <span className="font-medium text-fg">{primaryTeamName}</span>
                </>
              ) : "更新团队名称，成员归属与功能开通设置保持不变。"
            }
          />

          <form onSubmit={handleSubmit} className="mt-6" noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`rename-${tier}-team-name`}>团队名称</FieldLabel>
                <Input
                  id={`rename-${tier}-team-name`}
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={NAME_MAX}
                />
              </Field>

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
                  disabled={!trimmed || !changed || isPending}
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
