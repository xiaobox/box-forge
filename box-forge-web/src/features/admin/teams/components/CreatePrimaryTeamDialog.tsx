import { Building2 } from "lucide-react";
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
  onSubmit: (name: string) => void;
  isPending: boolean;
  errorMessage?: string;
}

const NAME_MAX = 64;

/** 创建一级团队（仅 system_admin 可见入口）。提交交父层 mutation，成功后由父层关闭。 */
export function CreatePrimaryTeamDialog({
  open,
  onOpenChange,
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
            icon={<Building2 size={20} strokeWidth={1.75} />}
            title="创建一级团队"
            description="在组织里开一座新工坊。"
          />

          <form onSubmit={handleSubmit} className="mt-6" noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="primary-team-name">团队名称</FieldLabel>
                <Input
                  id="primary-team-name"
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="增长 / 美术 / 平台"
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
