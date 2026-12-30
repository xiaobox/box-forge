import * as Dialog from "@radix-ui/react-dialog";
import { FolderOpen } from "lucide-react";
import { useState } from "react";
import type { ActiveProject, PromptTemplate, TemplateVisibility } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import {
  ForgeDialogCloseButton,
  ProjectIcon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "../../../shared/components/forge";
import { canSaveDraft, PROMPT_SAVE_MAXIMUM } from "../lib/templateFilters";
import { TagPicker } from "./TagPicker";

const ALL_PROJECT = "__all__";

function ProjectScopeOption({
  project,
  label,
}: {
  project: ActiveProject | null;
  label: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {project ? (
        <ProjectIcon
          name={project.name}
          color={project.color}
          iconUrl={project.icon_url}
          decorative
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-surface-3 text-fg-subtle"
        >
          <FolderOpen size={13} strokeWidth={1.75} />
        </span>
      )}
      <span className="truncate">{label}</span>
      {project?.is_default && (
        <span className="ml-1 shrink-0 rounded bg-surface-3 px-1 text-2xs text-fg-subtle">
          默认
        </span>
      )}
    </span>
  );
}

export interface SaveSubmitPayload {
  title: string;
  prompt: string;
  negative_prompt: string | null;
  visibility: TemplateVisibility;
  tags: string[];
  project_id: string | null;
  clear_project: boolean;
}

interface Props {
  open: boolean;
  editing: PromptTemplate | null;
  initialPrompt: string;
  defaultProjectId?: string | null;
  projects: ActiveProject[];
  /** 已有标签池（去重），供从已存预设里挑选 */
  suggestedTags?: string[];
  submitting: boolean;
  /** 保存失败时的 inline 错误文案（如后端 422） */
  errorMessage?: string | null;
  onSubmit: (payload: SaveSubmitPayload, editingId: string | null) => void;
  onClose: () => void;
}

export function SaveTemplateDialog({
  open,
  editing,
  initialPrompt,
  defaultProjectId = null,
  projects,
  suggestedTags = [],
  submitting,
  errorMessage,
  onSubmit,
  onClose,
}: Props) {
  const [title, setTitle] = useState(editing?.title ?? "");
  const [prompt, setPrompt] = useState(editing?.prompt ?? initialPrompt);
  const [negative, setNegative] = useState(editing?.negative_prompt ?? "");
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const initialProjectSel = editing
    ? (editing.project_id ?? ALL_PROJECT)
    : (defaultProjectId ?? ALL_PROJECT);
  const [projectSel, setProjectSel] = useState<string>(initialProjectSel);
  const [visibility, setVisibility] = useState<TemplateVisibility>(editing?.visibility ?? "private");
  const selectedProject =
    projectSel === ALL_PROJECT
      ? null
      : (projects.find((project) => project.id === projectSel) ?? null);
  const selectedProjectLabel = selectedProject?.name ?? "全部项目";

  const isEdit = editing !== null;
  const promptLen = countUnicodeCodePoints(prompt.trim());
  const promptTooLong = promptLen > PROMPT_SAVE_MAXIMUM;
  const negativeTooLong =
    countUnicodeCodePoints(negative.trim()) > PROMPT_SAVE_MAXIMUM;
  const canSubmit =
    title.trim().length > 0 &&
    canSaveDraft(prompt) &&
    !promptTooLong &&
    !negativeTooLong &&
    !submitting;

  const submit = () => {
    if (!canSubmit) return;
    const project_id = projectSel === ALL_PROJECT ? null : projectSel;
    onSubmit(
      {
        title: title.trim(),
        prompt: prompt.trim(),
        negative_prompt: negative.trim() || null,
        visibility,
        tags,
        project_id,
        clear_project: isEdit && project_id === null,
      },
      editing?.id ?? null,
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-[18px] border border-border bg-surface p-6 shadow-elev-3 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <Dialog.Close asChild>
            <ForgeDialogCloseButton className="absolute right-4 top-4 z-10" />
          </Dialog.Close>
          <Dialog.Title className="pr-14 font-display text-base font-bold tracking-tight text-fg">
            {isEdit ? "编辑提示词预设" : "保存为预设"}
          </Dialog.Title>
          <Dialog.Description className="mt-0.5 pr-14 text-2xs text-fg-subtle">
            {isEdit
              ? "修改标题、标签、项目范围、可见范围与提示词"
              : "把当前提示词存进风格库，方便下次复用"}
          </Dialog.Description>

          <div className="mt-4 flex flex-col gap-3">
            <label className="text-xs text-fg-muted">
              标题
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                className="mt-1 h-9 w-full rounded-md border border-transparent bg-surface-2 px-2 text-sm text-fg outline-none focus-visible:border-ember-500/40"
              />
            </label>

            <div className="text-xs text-fg-muted">
              标签
              <div className="mt-1">
                <TagPicker value={tags} onChange={setTags} suggestions={suggestedTags} />
              </div>
            </div>

            <label className="text-xs text-fg-muted">
              项目范围
              <Select value={projectSel} onValueChange={setProjectSel}>
                <SelectTrigger aria-label="项目范围" className="mt-1 h-9">
                  <ProjectScopeOption project={selectedProject} label={selectedProjectLabel} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_PROJECT} className="py-2">
                    <ProjectScopeOption project={null} label="全部项目" />
                  </SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="py-2">
                      <ProjectScopeOption project={p} label={p.name} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="text-xs text-fg-muted">
              可见范围
              <div className="mt-1 flex gap-2">
                {(["private", "public"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVisibility(v)}
                    className={
                      "flex-1 rounded-md px-3 py-1.5 text-xs transition-colors duration-instant " +
                      (visibility === v
                        ? "bg-ember-500 text-fg-on-ember"
                        : "bg-surface-2 text-fg-subtle hover:text-fg")
                    }
                  >
                    {v === "private" ? "仅自己" : "公开给所有人"}
                  </button>
                ))}
              </div>
            </div>

            <label className="text-xs text-fg-muted">
              负向提示词（可选）
              <input
                value={negative}
                onChange={(e) => setNegative(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-transparent bg-surface-2 px-2 text-sm text-fg outline-none focus-visible:border-ember-500/40"
              />
            </label>

            <label className="text-xs text-fg-muted">
              提示词
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                className={
                  "mt-1 w-full rounded-md border bg-surface-2 px-2 py-1.5 text-sm text-fg outline-none " +
                  (promptTooLong
                    ? "border-error/50 focus-visible:border-error"
                    : "border-transparent focus-visible:border-ember-500/40")
                }
              />
              <p
                className={
                  "mt-1 text-right text-2xs " + (promptTooLong ? "text-error" : "text-fg-subtle")
                }
              >
                {promptLen}/{PROMPT_SAVE_MAXIMUM}
                {promptTooLong ? `（已超 ${promptLen - PROMPT_SAVE_MAXIMUM} 字，请删减后再保存）` : ""}
              </p>
            </label>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-error/30 bg-error/10 px-3 py-2 text-2xs text-error"
            >
              {errorMessage}
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-xs text-fg-subtle transition-colors duration-instant hover:text-fg"
            >
              取消
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="btn-forge rounded-md bg-ember-500 px-4 py-1.5 text-xs font-semibold text-fg-on-ember transition-colors duration-short ease-move hover:bg-ember-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isEdit ? "确认更新" : submitting ? "保存中…" : "保存"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
