import { Building2, Network, Shuffle, UserMinus } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import type { TeamChangeInput, UserAdminItem } from "../../../../lib/types";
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
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
} from "../../../../shared/components/forge";
import type { PrimaryTeamNode } from "../../teams/types";

interface Props {
  open: boolean;
  user: UserAdminItem;
  primaryTeams: PrimaryTeamNode[];
  isPending: boolean;
  errorMessage?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: TeamChangeInput) => void;
}

// "移出团队" 哨兵，与真实二级 team id（uuid）不冲突。
const REMOVE = "__remove__";

function teamSelectionLabel(value: string, primaryTeams: PrimaryTeamNode[]): string {
  if (value === REMOVE) return "未分配团队";
  for (const primary of primaryTeams) {
    const secondary = primary.secondary_teams.find((item) => item.id === value);
    if (secondary) return `${primary.name} · ${secondary.name}`;
  }
  return "选择团队";
}

export function ChangeTeamDialog({
  open,
  user,
  primaryTeams,
  isPending,
  errorMessage,
  onOpenChange,
  onSubmit,
}: Props) {
  // 单个下拉：一级作清晰区块头、二级是选项，选二级即定（一级后端自动从二级对齐），
  // 省掉旧版「先选一级→二级重置→再选二级」的两步抖动。
  const current = user.secondary_teams[0]?.id ?? REMOVE;
  const [value, setValue] = useState<string>(current);

  useEffect(() => {
    if (open) setValue(user.secondary_teams[0]?.id ?? REMOVE);
  }, [open, user]);

  // 只列出有二级团队的一级团队（没有二级就无法编入）。
  const assignable = primaryTeams.filter((p) => p.secondary_teams.length > 0);
  const isRemove = value === REMOVE;
  const changed = value !== current;
  const disabled = isPending || !changed;
  const selectedTeamLabel = teamSelectionLabel(value, primaryTeams);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    onSubmit({ secondary_team_id: isRemove ? null : value });
  }

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent>
        <ForgeDialogBody>
          <ForgeDialogHeader
            icon={<Shuffle size={20} strokeWidth={1.75} />}
            title="调整团队归属"
            description={
              <>
                把 <span className="font-medium text-fg">{user.display_name}</span> 调到另一个团队
              </>
            }
          />

          <form onSubmit={handleSubmit} className="mt-6" noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="team-select">团队</FieldLabel>
                <Select value={value} onValueChange={setValue}>
                  <SelectTrigger id="team-select" aria-label="团队" className="mt-1.5">
                    <span className="truncate">{selectedTeamLabel}</span>
                  </SelectTrigger>
                  <SelectContent className="w-[360px] max-w-[calc(100vw-48px)]">
                    {assignable.map((primary, index) => (
                      <Fragment key={primary.id}>
                        {index > 0 && <SelectSeparator className="my-1.5" />}
                        <SelectGroup>
                          <SelectLabel className="px-2.5 pb-1.5 pt-2.5 normal-case tracking-normal text-fg">
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                aria-hidden="true"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-ember-500/10 text-ember-text"
                              >
                                <Building2 size={15} strokeWidth={1.8} />
                              </span>
                              <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="truncate text-sm font-semibold">
                                  {primary.name}
                                </span>
                                <span className="text-xs font-normal text-fg-subtle">
                                  一级团队
                                </span>
                              </span>
                            </span>
                          </SelectLabel>
                          {primary.secondary_teams.map((secondary) => (
                            <SelectItem
                              key={secondary.id}
                              value={secondary.id}
                              textValue={`${primary.name} · ${secondary.name}`}
                              className="py-2.5 pl-7"
                            >
                              <span className="flex min-w-0 items-start gap-2.5">
                                <span
                                  aria-hidden="true"
                                  className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-fg-subtle"
                                >
                                  <Network size={15} strokeWidth={1.8} />
                                </span>
                                <span className="flex min-w-0 flex-col gap-0.5">
                                  <span className="truncate">{secondary.name}</span>
                                  <span className="text-xs text-fg-subtle">
                                    二级团队 · {primary.name}
                                  </span>
                                </span>
                              </span>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </Fragment>
                    ))}
                    {assignable.length > 0 && <SelectSeparator />}
                    <SelectItem value={REMOVE} className="py-2.5">
                      <span className="flex min-w-0 items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-fg-subtle"
                        >
                          <UserMinus size={15} strokeWidth={1.8} />
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate">移出团队</span>
                          <span className="text-xs text-fg-subtle">回未分配团队池</span>
                        </span>
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
                <FieldDescription>
                  {isRemove
                    ? "将把该成员移出当前团队，回到未分配团队池。"
                    : "选择二级团队即可，一级团队会自动对齐。"}
                </FieldDescription>
              </Field>

              {assignable.length === 0 && (
                <Alert variant="neutral">还没有可指派的二级团队，先去团队管理新建。</Alert>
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
