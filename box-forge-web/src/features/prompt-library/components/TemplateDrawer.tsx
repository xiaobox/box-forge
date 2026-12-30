import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as Dialog from "@radix-ui/react-dialog";
import { FolderOpen, Library } from "lucide-react";
import { useState, type CSSProperties } from "react";
import type { PromptTemplate } from "../../../lib/types";
import { EmptyState, ForgeDialogCloseButton } from "../../../shared/components/forge";
import { useEntranceStagger } from "../../../shared/hooks/useEntranceStagger";
import { useDeleteTemplate, useTemplatesQuery } from "../hooks/usePromptTemplates";
import {
  categoryTags,
  matchesTags,
  visibleInTab,
  type DrawerTab,
} from "../lib/templateFilters";
import { TemplateCard } from "./TemplateCard";
import { TemplateCategoryStrip } from "./TemplateCategoryStrip";
import { TemplateTabs } from "./TemplateTabs";

interface Props {
  open: boolean;
  activeTab: DrawerTab;
  activeTags: string[];
  projectId: string | null;
  projectName?: string | null;
  onTabChange: (tab: DrawerTab) => void;
  onToggleTag: (tag: string) => void;
  onClearTags: () => void;
  onApply: (t: PromptTemplate) => void;
  onEdit: (t: PromptTemplate) => void;
  onClose: () => void;
}

const OVERLAY =
  "fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0";

// centered 面板：必须带 slide-1/2 配套，否则插件 keyframe 覆盖 transform 会让面板飞入（见 接口约定 弹层规范）
const CONTENT =
  "fixed left-1/2 top-1/2 z-50 flex max-h-[86vh] w-[min(94vw,860px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-elev-3 outline-none " +
  "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95 " +
  "data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-1/2 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-1/2";

export function TemplateDrawer({
  open,
  activeTab,
  activeTags,
  projectId,
  projectName = null,
  onTabChange,
  onToggleTag,
  onClearTags,
  onApply,
  onEdit,
  onClose,
}: Props) {
  const publicQ = useTemplatesQuery("public");
  const mineQ = useTemplatesQuery("mine");
  const [pendingDelete, setPendingDelete] = useState<PromptTemplate | null>(null);
  const del = useDeleteTemplate({ onSuccess: () => setPendingDelete(null) });

  const currentQ = activeTab === "mine" ? mineQ : publicQ;
  const list = currentQ.data ?? [];
  const tags = categoryTags(list);
  const visible = list.filter(
    (t) => visibleInTab(t, activeTab, { projectId }) && matchesTags(t, activeTags),
  );
  const delayFor = useEntranceStagger(visible.length, visible[0]?.id);
  const scopeProjectName = projectId === null ? null : (projectName ?? "当前项目");
  const emptyDescription =
    activeTab === "mine"
      ? scopeProjectName
        ? `当前只显示「全部项目」和「${scopeProjectName}」下的预设。`
        : "在提示词框里写好后，点「保存为预设」就会出现在这里。"
      : scopeProjectName
        ? `当前只显示「全部项目」和「${scopeProjectName}」下的公开模板。`
        : "换个分类，或切到「我的预设」看看。";

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={OVERLAY} />
        <Dialog.Content className={CONTENT} aria-describedby={undefined}>
          {/* Header —— ember 渐隐工坊感 */}
          <div className="relative shrink-0 border-b border-border bg-gradient-to-b from-ember-500/[0.07] to-transparent px-6 pb-4 pt-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-fg-subtle">
              prompt template
            </p>
            <div className="mt-1 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Dialog.Title className="font-display text-xl font-bold tracking-tight text-fg">
                  风格库
                </Dialog.Title>
                <p className="mt-0.5 text-2xs text-fg-subtle">
                  从团队沉淀的提示词里挑一个，一键套用到当前画布
                </p>
              </div>
              <Dialog.Close asChild>
                <ForgeDialogCloseButton />
              </Dialog.Close>
            </div>
          </div>

          {/* 控制区：tab + 分类 */}
          <div className="shrink-0 space-y-3 border-b border-border px-6 py-4">
            <TemplateTabs active={activeTab} onChange={onTabChange} />
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-surface-2/60 px-3 py-2">
              <span className="inline-flex min-w-0 items-center gap-2 text-2xs text-fg-muted">
                <FolderOpen size={13} strokeWidth={1.75} className="shrink-0 text-fg-subtle" />
                <span className="shrink-0 font-medium text-fg-subtle">当前范围</span>
                {scopeProjectName ? (
                  <span className="min-w-0 truncate font-semibold text-fg">
                    含 <span className="text-ember-700 dark:text-ember-300">{scopeProjectName}</span> 全部预设
                  </span>
                ) : (
                  <span className="truncate font-semibold text-fg">全部项目预设</span>
                )}
              </span>
            </div>
            <TemplateCategoryStrip
              tags={tags}
              activeTags={activeTags}
              onToggle={onToggleTag}
              onClear={onClearTags}
            />
          </div>

          {/* 列表区 */}
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {currentQ.isLoading ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="skeleton-forge h-36 rounded-lg" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <EmptyState
                icon={<Library size={22} strokeWidth={1.75} />}
                title={activeTab === "mine" ? "还没有自己的预设" : "这个分类还没有模板"}
                description={emptyDescription}
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {visible.map((t, i) => (
                  <div
                    key={t.id}
                    className="forge-rise"
                    style={{ "--rise-delay": `${delayFor(i)}ms` } as CSSProperties}
                  >
                    <TemplateCard
                      template={t}
                      onApply={onApply}
                      onEdit={onEdit}
                      onDelete={setPendingDelete}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>

      <AlertDialog.Root
        open={pendingDelete !== null}
        onOpenChange={(o) => {
          if (!o) setPendingDelete(null);
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[60] w-[calc(100vw-32px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-surface p-6 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
            <AlertDialog.Title className="text-lg font-bold text-fg">
              删除这个预设？
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm leading-relaxed text-fg-muted">
              删除后无法恢复。
            </AlertDialog.Description>
            <div className="mt-6 flex items-center justify-end gap-4">
              <AlertDialog.Cancel asChild>
                <button
                  type="button"
                  className="h-9 px-3 text-sm font-medium text-fg-muted transition-colors hover:text-fg"
                >
                  取消
                </button>
              </AlertDialog.Cancel>
              <button
                type="button"
                disabled={del.isPending}
                onClick={() => {
                  if (pendingDelete) del.mutate(pendingDelete.id);
                }}
                className="inline-flex h-9 min-w-[88px] items-center justify-center rounded-lg border border-error/30 bg-transparent px-4 text-sm font-semibold text-error transition-colors duration-instant hover:bg-error/10 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/40"
              >
                {del.isPending ? "删除中…" : "确认删除"}
              </button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Dialog.Root>
  );
}
