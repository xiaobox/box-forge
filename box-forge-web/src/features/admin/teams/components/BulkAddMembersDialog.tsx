import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  ForgeDialogCloseButton,
  ForgeDialogContent,
  ForgeDialogHeader,
  ForgeDialogRoot,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../../shared/components/forge";
import { getUnassignedUsers } from "../api";
import type { SecondaryTeamNode, UnassignedUser } from "../types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  secondaryTeams: SecondaryTeamNode[];
  /** 默认目标二级团队（当前选中二级，否则该一级首个二级）。 */
  defaultSecondaryId: string | null;
  onSubmit: (secondaryId: string, userIds: string[]) => void;
  isPending: boolean;
  errorMessage?: string;
}

const SEARCH_DEBOUNCE_MS = 250;
const NO_TARGET = "__no_target__";

function Avatar({ user }: { user: UnassignedUser }) {
  if (user.avatar_url) {
    return (
      <img
        src={user.avatar_url}
        alt=""
        className="h-8 w-8 shrink-0 rounded-full object-cover"
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-3 text-xs font-semibold text-fg-muted"
    >
      {user.initials ?? user.name.slice(0, 1)}
    </span>
  );
}

/**
 * 批量把无团队用户编入某二级团队。只列全局无团队池（后端 ADR-7），
 * 搜索防抖、多选 checkbox、目标二级团队 select。提交交父层 mutation。
 */
export function BulkAddMembersDialog({
  open,
  onOpenChange,
  secondaryTeams,
  defaultSecondaryId,
  onSubmit,
  isPending,
  errorMessage,
}: Props) {
  const [rawSearch, setRawSearch] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [targetId, setTargetId] = useState<string>(defaultSecondaryId ?? "");

  // 关闭时清空全部表单态；打开时把目标对齐到当前默认二级。
  useEffect(() => {
    if (!open) {
      setRawSearch("");
      setSearch("");
      setSelected(new Set());
      return;
    }
    setTargetId(defaultSecondaryId ?? secondaryTeams[0]?.id ?? "");
  }, [open, defaultSecondaryId, secondaryTeams]);

  // 搜索防抖：避免每次按键打一次 /unassigned-users。
  useEffect(() => {
    const t = setTimeout(() => setSearch(rawSearch.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [rawSearch]);

  const { data: users = [], isLoading } = useQuery({
    queryKey: ["admin", "teams", "unassigned", search],
    queryFn: () => getUnassignedUsers(search || undefined),
    enabled: open,
    staleTime: 10 * 1000,
  });

  function toggle(userId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(userId) ? next.delete(userId) : next.add(userId);
      return next;
    });
  }

  const selectedIds = useMemo(() => Array.from(selected), [selected]);
  const canSubmit = selectedIds.length > 0 && targetId !== "" && !isPending;

  function handleSubmit() {
    if (!canSubmit) return;
    onSubmit(targetId, selectedIds);
  }

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent
        size="lg"
        className="flex max-h-[calc(100vh-48px)] flex-col"
        hideClose
      >
          <ForgeDialogCloseButton
            className="absolute right-4 top-4 z-10"
            onClick={() => onOpenChange(false)}
          />

          <div className="shrink-0 px-6 pt-6 sm:px-8 sm:pt-7">
            <ForgeDialogHeader
              icon={<UserPlus size={20} strokeWidth={1.75} />}
              title="批量添加成员"
              description="从未分配团队的同事里挑人，编入二级团队。"
            />

            <div className="mt-5">
              <SearchInput
                value={rawSearch}
                onChange={(e) => setRawSearch(e.target.value)}
                placeholder="搜索姓名 / 邮箱 / 缩写"
              />
            </div>
          </div>

          <div className="mt-3 min-h-[120px] flex-1 overflow-y-auto px-6 sm:px-8">
            {isLoading ? (
              <p className="py-8 text-center text-sm text-fg-subtle">加载中…</p>
            ) : users.length === 0 ? (
              <EmptyState
                title="暂无未分配团队的成员"
                description={search ? "换个关键词试试。" : "所有成员都已编入团队。"}
                className="border-0 bg-transparent py-10"
              />
            ) : (
              <ul className="flex flex-col gap-1">
                {users.map((user) => {
                  const checked = selected.has(user.id);
                  return (
                    <li key={user.id}>
                      <label
                        className={
                          "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors duration-instant " +
                          (checked
                            ? "border-ember-500/40 bg-ember-500/[0.08]"
                            : "border-transparent hover:bg-surface-2")
                        }
                      >
                        <Checkbox
                          checked={checked}
                          onChange={() => toggle(user.id)}
                          aria-label={user.name}
                        />
                        <Avatar user={user} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-fg">
                            {user.name}
                          </span>
                          {user.email && (
                            <span className="block truncate text-2xs text-fg-subtle">
                              {user.email}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="shrink-0 border-t border-border px-6 py-4 sm:px-8">
            {errorMessage && (
              <Alert
                role="alert"
                variant="error"
                className="mb-3"
              >
                {errorMessage}
              </Alert>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-fg-muted">
                编入
                <Select
                  value={targetId || NO_TARGET}
                  onValueChange={(next) => setTargetId(next === NO_TARGET ? "" : next)}
                >
                  <SelectTrigger aria-label="目标二级团队" className="h-9 w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {secondaryTeams.length === 0 ? (
                      <SelectItem value={NO_TARGET} disabled>
                        暂无二级团队
                      </SelectItem>
                    ) : (
                      secondaryTeams.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </label>
              <div className="flex items-center gap-4">
                <span className="text-xs tabular-nums text-fg-subtle">
                  已选 {selectedIds.length}
                </span>
                <Button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  variant="forge"
                  size="sm"
                  className="rounded-[10px]"
                >
                  {isPending ? "添加中…" : `添加 ${selectedIds.length}`}
                </Button>
              </div>
            </div>
          </div>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
