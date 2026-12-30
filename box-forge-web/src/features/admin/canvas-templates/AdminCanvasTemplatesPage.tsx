import { LayoutTemplate } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  SearchInput,
  Skeleton,
  ToggleGroup,
  type ToggleOption,
} from "../../../shared/components/forge";
import { templateEditPath } from "../../../shared/generations/routes";
import { userMessage } from "../../../lib/userMessage";
import { useDebouncedValue } from "../../canvas/hooks/useDebouncedValue";
import { RenameTemplateDialog } from "../../canvas/templates/RenameTemplateDialog";
import { TemplatePreviewDialog } from "../../canvas/templates/TemplatePreviewDialog";
import { isNotFound, useDeleteTemplate } from "../../canvas/templates/useTemplates";
import type { TemplateRenameTarget } from "../../canvas/types";
import { AdminTemplatesTable } from "./AdminTemplatesTable";
import type { AdminCanvasTemplateItem, AdminTemplateScope } from "./types";
import { ADMIN_TEMPLATE_PAGE_SIZE, useAdminTemplates } from "./useAdminTemplates";
import { useAuthStore } from "../../auth/store";
import { AdminPagination } from "../shared/AdminPagination";
import { useCursorPagination } from "../shared/useCursorPagination";

const SCOPE_OPTIONS: ToggleOption<AdminTemplateScope>[] = [
  { value: "all", label: "全部" },
  { value: "manageable", label: "我可管理的" },
];

/**
 * 管理中心「画布模版」（spec §10.2，E1）：全部模版（系统模版在前）+ 名称 / 归属人搜索 +「全部 / 我可管理的」（记在地址里，D48）。
 * 预览用模版库同一个弹窗（只看，没有新建按钮）；编辑进模版编辑器；重命名、删除复用模版库的弹窗与接口。
 */
export function AdminCanvasTemplatesPage({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const location = useLocation();
  const scope: AdminTemplateScope = params.get("scope") === "manageable" ? "manageable" : "all";
  const q = params.get("q") ?? "";
  const ownerQ = params.get("owner_q") ?? "";
  const search = useDebouncedValue(q.trim(), 250);
  const ownerSearch = useDebouncedValue(ownerQ.trim(), 250);
  const list = useAdminTemplates(scope, search, ownerSearch);
  const sessionVersion = useAuthStore(state => state.sessionVersion);
  const user = useAuthStore(state => state.user);
  const view = JSON.stringify([sessionVersion, user?.id, user?.role, user?.managed_primary_team_id, scope, q, ownerQ]);
  const pagination = useCursorPagination(list, view, q.trim() !== search || ownerQ.trim() !== ownerSearch);
  const items = pagination.items;
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [previewExample, setPreviewExample] = useState(false);
  const [renaming, setRenaming] = useState<TemplateRenameTarget | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<AdminCanvasTemplateItem | null>(null);
  const remove = useDeleteTemplate();

  const updateFilter = (key: string, value: string, defaultValue = "") => {
    const next = new URLSearchParams(params);
    if (value === defaultValue) next.delete(key); else next.set(key, value);
    void navigate({ pathname: location.pathname, search: next.toString(), hash: location.hash }, { replace: true, state: location.state });
  };
  const setScope = (next: AdminTemplateScope) => updateFilter("scope", next, "all");

  const filtered = search !== "" || ownerSearch !== "";
  // 已经有行时，续页或后台重拉失败保留当前页并给「重试」。
  const hasRows = list.data !== undefined;
  let body;
  if (list.isError && !hasRows) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border py-16 text-center">
        <p className="text-sm font-medium text-fg">模版列表没加载出来</p>
        <p className="text-xs text-fg-subtle">{userMessage(list.error, "请检查网络后重试。")}</p>
        <Button variant="anvil" onClick={() => void list.refetch()}>
          重试
        </Button>
      </div>
    );
  } else if (list.isLoading) {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 rounded-lg" />
        ))}
      </div>
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        icon={<LayoutTemplate size={24} strokeWidth={1.75} />}
        title={filtered ? "没有匹配的模版" : scope === "manageable" ? "你管理的范围里还没有模版" : "还没有人发布模版"}
        description={filtered ? "换个关键词试试。" : undefined}
        className="rounded-xl border border-border py-16"
      />
    );
  } else {
    body = (
      <AdminTemplatesTable
        items={items}
        onPreview={(item) => {
          setPreviewExample(item.is_example);
          setPreviewing(item.id);
        }}
        onEdit={(item) => navigate(templateEditPath(item.id, "admin"))}
        onRename={(item) => setRenaming({ id: item.id, title: item.title, version: item.version })}
        onDelete={(item) => {
          remove.reset();
          setDeleting(item);
          setDeleteOpen(true);
        }}
      />
    );
  }

  let footer = null;
  if (list.isError && hasRows) {
    footer = (
      <div role="alert" className="flex flex-wrap items-center justify-center gap-3 text-center">
        <p className="text-xs text-fg-subtle">
          {list.isFetchNextPageError ? "更多模版没加载出来" : "模版列表没刷新成功"}，{userMessage(list.error, "请检查网络后重试。")}
        </p>
        <Button
          variant="anvil"
          size="sm"
          loading={list.isFetching}
          onClick={() => void (list.isFetchNextPageError ? pagination.retryNext() : list.refetch())}
        >
          重试
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        {!embedded && <h2 className="font-display text-xl font-bold tracking-tight text-fg">画布模版</h2>}
        <p className="text-sm text-fg-muted">预览全员可用的画布模版；你管理范围内成员的模版可以编辑、重命名、删除。</p>
      </header>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* SearchInput 外层自带 w-full、className 落在里面的 input 上：宽度由外面这层定（同 TemplateBrowser / UsersToolbar） */}
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="w-full sm:w-56">
            <SearchInput
              aria-label="搜索模版名称"
              placeholder="搜索模版名称"
              value={q}
              onChange={(event) => updateFilter("q", event.target.value)}
            />
          </div>
          <div className="w-full sm:w-48">
            <SearchInput
              aria-label="搜索归属人"
              placeholder="搜索归属人"
              value={ownerQ}
              onChange={(event) => updateFilter("owner_q", event.target.value)}
            />
          </div>
        </div>
        <ToggleGroup value={scope} onValueChange={setScope} options={SCOPE_OPTIONS} ariaLabel="模版范围" size="sm" />
      </div>
      {body}
      {footer}
      {hasRows && <AdminPagination
        range={<>第 {items.length ? pagination.index * ADMIN_TEMPLATE_PAGE_SIZE + 1 : 0}–{items.length ? pagination.index * ADMIN_TEMPLATE_PAGE_SIZE + items.length : 0} 个模版 · 第 {pagination.index + 1} 页</>}
        canPrev={pagination.canPrev} canNext={pagination.canNext} disabled={pagination.disabled}
        onPrev={pagination.previous} onNext={() => void pagination.next()} />}
      <TemplatePreviewDialog
        templateId={previewing}
        isExample={previewExample}
        onOpenChange={(open) => {
          if (!open) setPreviewing(null);
        }}
        mode="view"
      />
      <RenameTemplateDialog
        item={renaming}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) remove.reset();
        }}
        title={`确定删除「${deleting?.title ?? ""}」吗？`}
        description="删除后这个模版不再用于新建画布，已经用它创建的画布不受影响。"
        confirmLabel="删除模版"
        isPending={remove.isPending}
        errorMessage={remove.isError ? userMessage(remove.error, "没有删除成功，请稍后再试") : undefined}
        onConfirm={() => {
          if (!deleting) return;
          const close = () => setDeleteOpen(false);
          remove.mutate(deleting.id, {
            onSuccess: close,
            onError: (error) => {
              if (isNotFound(error)) close();
            },
          });
        }}
      />
    </div>
  );
}
