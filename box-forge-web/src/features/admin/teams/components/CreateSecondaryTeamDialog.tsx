import { FolderTree } from "lucide-react";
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

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  primaryTeamName: string;
  onSubmit: (name: string) => void;
  isPending: boolean;
  errorMessage?: string;
}

const NAME_MAX = 64;

/** 在某一级团队下创建二级团队。父一级名作只读上下文展示，提交交父层 mutation。 */
export function CreateSecondaryTeamDialog({
  open,
  onOpenChange,
  primaryTeamName,
  onSubmit,
  isPending,
  errorMessage,
}: Props) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open) setName("");
  }, [open]);

  const trimmed = name.trim();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed || isPending) return;
    onSubmit(trimmed);
  }

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent>
        <ForgeDialogBody>
          <ForgeDialogHeader
            icon={<FolderTree size={20} strokeWidth={1.75} />}
            title="创建二级团队"
            description={
              <>
                归属于 <span className="font-medium text-fg">{primaryTeamName}</span>
              </>
            }
          />

          <form onSubmit={handleSubmit} className="mt-6" noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="secondary-team-name">团队名称</FieldLabel>
                <Input
                  id="secondary-team-name"
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="UA / 运营 / 角色组"
                  maxLength={NAME_MAX}
                />
              </Field>

              {errorMessage && (
                <Alert
                  role="alert"
                  variant="error"
                >
                  {errorMessage}
                </Alert>
              )}

              <ForgeDialogFooter>
                <ForgeDialogClose asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                  >
                    取消
                  </Button>
                </ForgeDialogClose>
                <Button
                  type="submit"
                  disabled={!trimmed || isPending}
                  variant="forge"
                  size="sm"
                  className="rounded-[10px]"
                >
                  {isPending ? "创建中…" : "创建"}
                </Button>
              </ForgeDialogFooter>
            </FieldGroup>
          </form>
        </ForgeDialogBody>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
