import { useState, useEffect, useRef } from "react";
import { Check, Copy, Key } from "lucide-react";
import { ApiError } from "../../../lib/api";
import {
  Alert,
  Button,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  ForgeDialogBody,
  ForgeDialogClose,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/components/forge";
import { createApiToken } from "../api";
import type { ApiTokenCreated } from "../../../lib/types";

const EXPIRY_OPTIONS = [
  { label: "7 天", value: 7 },
  { label: "30 天", value: 30 },
  { label: "90 天（推荐）", value: 90 },
  { label: "365 天", value: 365 },
] as const;

const DEFAULT_EXPIRY = 90;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

/**
 * Create API Token dialog.
 *
 * On success, shows plaintext token in a one-time view.
 * Plaintext is ONLY stored in component-local state.
 * On close/re-open the state is reset — plaintext never reappears.
 */
export function CreateApiTokenDialog({ open, onOpenChange, onCreated }: Props) {
  // Form state
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<number>(DEFAULT_EXPIRY);

  // One-shot plaintext result — NEVER goes into TanStack Query or persisted state
  const [created, setCreated] = useState<ApiTokenCreated | null>(null);

  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset ALL state when dialog closes/reopens — plaintext purged here
  useEffect(() => {
    if (!open) {
      setName("");
      setExpiresInDays(DEFAULT_EXPIRY);
      setCreated(null);
      setIsPending(false);
      setError(null);
      setNameError(null);
      setCopied(false);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    }
  }, [open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setNameError(null);
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("名称不能为空");
      nameInputRef.current?.focus();
      return;
    }
    if (trimmed.length > 128) {
      setNameError("名称最长 128 个字符");
      return;
    }

    setIsPending(true);
    try {
      const result = await createApiToken({
        name: trimmed,
        expires_in_days: expiresInDays,
      });
      setCreated(result);
      onCreated?.();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setError("已达到最大 token 数量，请先撤销一个再创建。");
      } else if (err instanceof ApiError && err.status === 422) {
        setError("参数无效，请检查名称与有效期。");
      } else {
        setError("创建失败，请稍后再试。");
      }
    } finally {
      setIsPending(false);
    }
  }

  async function handleCopy() {
    if (!created?.token) return;
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied(true);
      copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable — silent fail (user can select text manually)
    }
  }

  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent size="lg">
        <ForgeDialogBody>
            {!created ? (
              /* ─── Form view ─────────────────────────────────── */
              <>
                <ForgeDialogHeader
                  icon={<Key size={20} strokeWidth={1.75} />}
                  title="锻造新 token"
                  description="token 将在创建后仅显示一次"
                />

                <form onSubmit={handleSubmit} className="mt-6" noValidate>
                  {/* Name */}
                  <FieldGroup>
                  <Field invalid={Boolean(nameError)}>
                    <FieldLabel htmlFor="token-name">名称</FieldLabel>
                    <Input
                      ref={nameInputRef}
                      id="token-name"
                      type="text"
                      autoFocus
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (nameError) setNameError(null);
                      }}
                      placeholder="CI pipeline / 本地脚本"
                      maxLength={128}
                      aria-invalid={Boolean(nameError)}
                    />
                    <FieldError>{nameError}</FieldError>
                  </Field>

                  {/* Expiry */}
                  <Field>
                    <FieldLabel htmlFor="token-expiry">有效期</FieldLabel>
                    <Select
                      value={String(expiresInDays)}
                      onValueChange={(next) => setExpiresInDays(Number(next))}
                    >
                      <SelectTrigger id="token-expiry" aria-label="有效期" className="mt-1.5">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EXPIRY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={String(opt.value)}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  {error && (
                    <Alert
                      role="alert"
                      variant="error"
                    >
                      {error}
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
                      disabled={isPending}
                      variant="forge"
                      size="sm"
                      className="rounded-[10px]"
                    >
                      {isPending ? "锻造中…" : "锻造 token"}
                    </Button>
                  </ForgeDialogFooter>
                  </FieldGroup>
                </form>
              </>
            ) : (
              /* ─── Success view ──────────────────────────────── */
              <>
                <ForgeDialogHeader
                  icon={<Key size={20} strokeWidth={1.75} />}
                  title="Token 锻造完成"
                  description={created.name}
                />

                {/* One-time plaintext warning */}
                <Alert variant="forge" className="mt-5 rounded-lg px-4 py-3">
                  <strong className="font-semibold text-ember-text">
                    这是这把 token 唯一一次显示。
                  </strong>{" "}
                  关闭后无法再看到 — 现在请复制到 CLI 配置。
                </Alert>

                {/* Plaintext box */}
                <div className="mt-4 flex items-center gap-2 rounded-lg border border-border-strong bg-surface-2 px-4 py-3">
                  <code className="min-w-0 flex-1 break-all font-mono text-sm text-fg">
                    {created.token}
                  </code>
                  <IconButton
                    type="button"
                    onClick={handleCopy}
                    label="复制 token"
                    className="shrink-0"
                  >
                    {copied ? (
                      <Check size={15} strokeWidth={2} className="text-success" />
                    ) : (
                      <Copy size={15} strokeWidth={1.75} />
                    )}
                  </IconButton>
                </div>

                {/* Token meta */}
                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-fg-muted">前缀</p>
                    <p className="mt-0.5 font-mono text-fg">{created.token_prefix}…</p>
                  </div>
                  <div>
                    <p className="text-fg-muted">到期</p>
                    <p className="mt-0.5 tabular-nums text-fg">
                      {created.expires_at
                        ? new Date(created.expires_at).toLocaleDateString("zh-CN", {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                          })
                        : "永不过期"}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex justify-end">
                  <ForgeDialogClose asChild>
                    <Button
                      type="button"
                      variant="forge"
                      size="sm"
                      className="rounded-[10px]"
                    >
                      完成
                    </Button>
                  </ForgeDialogClose>
                </div>
              </>
            )}
        </ForgeDialogBody>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
