import { useEffect, useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import {
  Alert,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  ForgeDialogBody,
  ForgeDialogClose,
  ForgeDialogContent,
  ForgeDialogDescription,
  ForgeDialogFooter,
  ForgeDialogRoot,
  ForgeDialogTitle,
  Input,
  ToggleGroup,
} from "../../../shared/components/forge";
import { uploadProjectIcon } from "./api";
import { PROJECT_COLORS, PROJECT_COLOR_KEYS } from "./projectColors";
import type { ProjectColor, ProjectStatus } from "../../../lib/types";

export interface ProjectFormValues {
  name: string;
  color: ProjectColor | null;
  status: ProjectStatus;
  icon_storage_key?: string | null;
}

interface ProjectFormInitialValues extends ProjectFormValues {
  icon_url?: string | null;
  is_default?: boolean;
}

interface Props {
  open: boolean;
  mode: "create" | "edit";
  initial?: ProjectFormInitialValues;
  errorMessage?: string;
  isPending?: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: ProjectFormValues) => void;
}

const EMPTY: ProjectFormInitialValues = {
  name: "",
  color: null,
  status: "active",
  icon_storage_key: null,
  icon_url: null,
};

export function ProjectFormDialog({
  open,
  mode,
  initial,
  errorMessage,
  isPending = false,
  onOpenChange,
  onSubmit,
}: Props) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<ProjectColor | null>(null);
  const [status, setStatus] = useState<ProjectStatus>("active");
  const [iconKey, setIconKey] = useState<string | null | undefined>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [iconUploading, setIconUploading] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [iconError, setIconError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewObjectUrlRef = useRef<string | null>(null);

  function releaseObjectPreview() {
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
  }

  useEffect(() => {
    if (open) {
      const base = initial ?? EMPTY;
      releaseObjectPreview();
      setName(base.name);
      setColor(base.color);
      setStatus(base.status);
      setIconKey(base.icon_storage_key);
      setIconPreviewUrl(base.icon_url ?? null);
      setNameError(null);
      setIconError(null);
    }
  }, [open, initial]);

  useEffect(() => () => releaseObjectPreview(), []);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const previousPreviewUrl = iconPreviewUrl;
    const previousIconKey = iconKey;
    const previousObjectUrl = previewObjectUrlRef.current;
    const localPreviewUrl = URL.createObjectURL(file);
    previewObjectUrlRef.current = localPreviewUrl;
    setIconPreviewUrl(localPreviewUrl);
    setIconUploading(true);
    setIconError(null);
    try {
      const out = await uploadProjectIcon(file);
      if (previousObjectUrl && previousObjectUrl !== localPreviewUrl) {
        URL.revokeObjectURL(previousObjectUrl);
      }
      setIconKey(out.icon_storage_key);
    } catch {
      URL.revokeObjectURL(localPreviewUrl);
      previewObjectUrlRef.current = previousObjectUrl;
      setIconPreviewUrl(previousPreviewUrl);
      setIconKey(previousIconKey);
      setIconError("图标上传失败，请换一张 PNG / JPEG / WEBP 图片（小于 2MB）。");
    } finally {
      setIconUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("名称不能为空");
      return;
    }
    onSubmit({ name: trimmed, color, status, icon_storage_key: iconKey });
  }

  const title = mode === "create" ? "新建项目" : "编辑项目";
  const submitLabel = mode === "create" ? "创建" : "保存";
  const statusOptions: Array<{ value: ProjectStatus; label: string }> = [
    { value: "active", label: "启用" },
    { value: "disabled", label: "停用" },
  ];

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent>
        <ForgeDialogBody>
            <ForgeDialogTitle className="font-display text-lg font-bold tracking-tight text-fg">
              {title}
            </ForgeDialogTitle>
            <ForgeDialogDescription className="mt-1 text-xs text-fg-muted">
              项目用于给作品归类，仅管理员可维护。
            </ForgeDialogDescription>

            <form onSubmit={handleSubmit} className="mt-5" noValidate>
              <FieldGroup>
              <Field invalid={Boolean(nameError)}>
                <FieldLabel htmlFor="project-name">项目名称</FieldLabel>
                <Input
                  id="project-name"
                  type="text"
                  autoFocus
                  value={name}
                  maxLength={64}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="角色概念 / 场景原画"
                  aria-invalid={Boolean(nameError)}
                />
                <FieldError>{nameError}</FieldError>
              </Field>

              <Field>
                <FieldLabel as="span">颜色</FieldLabel>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PROJECT_COLOR_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={`选择颜色 ${key}`}
                      aria-pressed={color === key}
                      onClick={() => setColor(color === key ? null : key)}
                      className={
                        "h-8 w-8 rounded-full border-2 transition-transform duration-instant hover:scale-110 " +
                        (color === key
                          ? "border-fg ring-2 ring-ember-500/40"
                          : "border-transparent")
                      }
                      style={{ backgroundColor: PROJECT_COLORS[key] }}
                    />
                  ))}
                </div>
                <FieldDescription className="mt-2">
                  无图标时会用这个颜色作为项目标识底色，部分作品卡片里的项目标签也会沿用它。
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel as="span">图标（可选）</FieldLabel>
                <label className="group/icon mt-2 flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface-2/40 p-2.5 transition-colors duration-short hover:border-ember-500/40 hover:bg-surface-2 focus-within:border-ember-500 focus-within:ring-2 focus-within:ring-ember-500/20">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-2 text-fg-subtle transition-colors duration-short group-hover/icon:border-ember-500/40 group-hover/icon:text-ember-400">
                    {iconUploading ? (
                      iconPreviewUrl ? (
                        <div className="relative h-full w-full">
                          <img
                            src={iconPreviewUrl}
                            alt="项目图标预览"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-bg/35 backdrop-blur-[1px]">
                            <Loader2 size={18} className="animate-spin text-fg-on-ember" />
                          </span>
                        </div>
                      ) : (
                        <Loader2 size={18} className="animate-spin text-ember-text" />
                      )
                    ) : iconPreviewUrl ? (
                      <img
                        src={iconPreviewUrl}
                        alt="项目图标预览"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Upload size={18} strokeWidth={1.75} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-medium text-ember-400 underline-offset-4 group-hover/icon:underline">
                      选择图片
                    </span>
                    <span className="mt-0.5 block text-xs text-fg-subtle">
                      PNG / JPEG / WEBP，小于 2MB
                    </span>
                  </div>
                  <input
                    ref={fileRef}
                    data-testid="icon-file-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleFile}
                  />
                </label>
                <FieldError>{iconError}</FieldError>
              </Field>

              {mode === "edit" && (
                <Field>
                  <FieldLabel as="span">状态</FieldLabel>
                  <ToggleGroup
                    value={status}
                    onValueChange={setStatus}
                    options={statusOptions.map((opt) =>
                      opt.value === "disabled" && initial?.is_default
                        ? { ...opt, disabled: true }
                        : opt,
                    )}
                    ariaLabel="启停用"
                    className="mt-0.5 self-start"
                  />
                  {initial?.is_default && (
                    <FieldDescription className="mt-1">默认项目不可停用</FieldDescription>
                  )}
                </Field>
              )}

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
                  disabled={isPending || iconUploading}
                  variant="forge"
                  size="sm"
                  className="rounded-[10px]"
                >
                  {isPending ? "保存中…" : submitLabel}
                </Button>
              </ForgeDialogFooter>
              </FieldGroup>
            </form>
        </ForgeDialogBody>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
