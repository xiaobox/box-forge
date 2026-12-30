import { Bookmark, Library } from "lucide-react";
import { useMemo, useState } from "react";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import {
  useCreateTemplate,
  useTemplatesQuery,
  useUpdateTemplate,
} from "../hooks/usePromptTemplates";
import { useActiveProjects } from "../hooks/useActiveProjects";
import { usePromptLibrary } from "../hooks/usePromptLibrary";
import {
  applyTemplateText,
  canSaveDraft,
  PROMPT_SAVE_MAXIMUM,
  PROMPT_SAVE_MINIMUM,
} from "../lib/templateFilters";
import { TemplateDrawer } from "./TemplateDrawer";
import { SaveTemplateDialog, type SaveSubmitPayload } from "./SaveTemplateDialog";

interface Props {
  promptDraft: string;
  onApply: (text: string) => void;
  projectId?: string | null;
}

export function PromptLibraryToolbar({ promptDraft, onApply, projectId = null }: Props) {
  const lib = usePromptLibrary();
  const projectsQ = useActiveProjects();
  const mineQ = useTemplatesQuery("mine");
  const publicQ = useTemplatesQuery("public");
  const currentProjectName =
    projectId === null
      ? null
      : (projectsQ.data ?? []).find((p) => p.id === projectId)?.name;

  // 已有标签池：自己的 + 公开的模板标签去重，供保存弹窗里从已存预设挑选
  const suggestedTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of [...(mineQ.data ?? []), ...(publicQ.data ?? [])])
      for (const tag of t.tags) set.add(tag);
    return [...set];
  }, [mineQ.data, publicQ.data]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const create = useCreateTemplate({
    onSuccess: () => {
      setSaveError(null);
      lib.closeSave();
      lib.setActiveTab("mine");
    },
    onError: () => setSaveError("保存失败了，请检查内容后重试。"),
  });
  const update = useUpdateTemplate({
    onSuccess: () => {
      setSaveError(null);
      lib.closeSave();
    },
    onError: () => setSaveError("更新失败了，请检查内容后重试。"),
  });

  const closeSave = () => {
    setSaveError(null);
    lib.closeSave();
  };

  const editing =
    lib.save.editingId !== null
      ? ((mineQ.data ?? []).find((t) => t.id === lib.save.editingId) ?? null)
      : null;

  const draftLen = countUnicodeCodePoints(promptDraft.trim());
  const saveHint =
    draftLen <= PROMPT_SAVE_MINIMUM
      ? "提示词超过 50 字才能保存为预设"
      : draftLen > PROMPT_SAVE_MAXIMUM
        ? `提示词超过 ${PROMPT_SAVE_MAXIMUM} 字，请删减后再保存`
        : "把当前提示词存为预设";

  const onSubmit = (payload: SaveSubmitPayload, editingId: string | null) => {
    setSaveError(null);
    if (editingId) {
      update.mutate({
        id: editingId,
        input: {
          title: payload.title,
          prompt: payload.prompt,
          negative_prompt: payload.negative_prompt,
          visibility: payload.visibility,
          tags: payload.tags,
          project_id: payload.project_id,
          clear_project: payload.clear_project,
        },
      });
    } else {
      create.mutate({
        title: payload.title,
        prompt: payload.prompt,
        negative_prompt: payload.negative_prompt,
        visibility: payload.visibility,
        tags: payload.tags,
        project_id: payload.project_id,
      });
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={!canSaveDraft(promptDraft)}
        onClick={lib.openCreate}
        title={saveHint}
        className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-2xs text-fg-muted transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Bookmark size={12} strokeWidth={1.75} /> 保存为预设
      </button>
      <button
        type="button"
        onClick={() => lib.setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md bg-ember-500/10 px-2 py-1 text-2xs font-medium text-ember-700 transition-colors hover:bg-ember-500/20 dark:text-ember-text"
      >
        <Library size={12} strokeWidth={1.75} /> 风格库
      </button>

      <TemplateDrawer
        open={lib.open}
        activeTab={lib.activeTab}
        activeTags={lib.activeTags}
        projectId={projectId}
        projectName={currentProjectName}
        onTabChange={lib.setActiveTab}
        onToggleTag={lib.toggleTag}
        onClearTags={lib.clearTags}
        onApply={(t) => {
          onApply(applyTemplateText(t));
          lib.setOpen(false); // 应用即关窗，立刻看到 prompt 已填入
        }}
        onEdit={(t) => lib.openEdit(t.id)}
        onClose={() => lib.setOpen(false)}
      />

      {lib.save.open && (
        <SaveTemplateDialog
          open
          editing={editing}
          initialPrompt={promptDraft}
          defaultProjectId={projectId}
          projects={projectsQ.data ?? []}
          suggestedTags={suggestedTags}
          submitting={create.isPending || update.isPending}
          errorMessage={saveError}
          onSubmit={onSubmit}
          onClose={closeSave}
        />
      )}
    </div>
  );
}
