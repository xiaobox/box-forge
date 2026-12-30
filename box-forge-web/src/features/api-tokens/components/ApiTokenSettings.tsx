import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Key, Trash2, Plus } from "lucide-react";
import { ApiError } from "../../../lib/api";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Skeleton,
} from "../../../shared/components/forge";
import { listApiTokens, revokeApiToken } from "../api";
import { CreateApiTokenDialog } from "./CreateApiTokenDialog";
import type { ApiToken } from "../../../lib/types";

// ─── query key ───────────────────────────────────────────────────
export const API_TOKENS_QUERY_KEY = ["api-tokens"] as const;

// ─── date helpers ────────────────────────────────────────────────
function isExpired(token: ApiToken): boolean {
  if (!token.expires_at) return false;
  return new Date(token.expires_at) < new Date();
}

function isRevoked(token: ApiToken): boolean {
  return token.revoked_at !== null;
}

function isActive(token: ApiToken): boolean {
  return !isRevoked(token) && !isExpired(token);
}

function formatRelative(iso: string): string {
  const d = new Date(iso);
  const now = Date.now();
  const diff = now - d.getTime();
  const absDiff = Math.abs(diff);
  const future = diff < 0;
  if (absDiff < 60_000) return future ? "即将" : "刚刚";
  if (absDiff < 3_600_000) {
    const m = Math.round(absDiff / 60_000);
    return future ? `${m} 分钟后` : `${m} 分钟前`;
  }
  if (absDiff < 86_400_000) {
    const h = Math.round(absDiff / 3_600_000);
    return future ? `${h} 小时后` : `${h} 小时前`;
  }
  const days = Math.round(absDiff / 86_400_000);
  if (days < 365) return future ? `${days} 天后` : `${days} 天前`;
  const y = Math.round(days / 365);
  return future ? `${y} 年后` : `${y} 年前`;
}

function formatAbsolute(iso: string): string {
  return new Date(iso).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

// ─── shimmer skeleton (forge Pattern A) ──────────────────────────
function TokenListLoading() {
  return (
    <div data-testid="token-list-loading" className="space-y-2">
      {[0, 1, 2].map((i) => (
        <Skeleton
          key={i}
          className="h-16 rounded-lg"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </div>
  );
}

// ─── status badge ────────────────────────────────────────────────
function StatusBadge({ token }: { token: ApiToken }) {
  if (isRevoked(token)) {
    return (
      <Badge role="status" variant="error">
        已撤销
      </Badge>
    );
  }
  if (isExpired(token)) {
    return (
      <Badge role="status" variant="neutral">
        已过期
      </Badge>
    );
  }
  return (
    <Badge role="status" variant="success">
      有效
    </Badge>
  );
}

// ─── token row ────────────────────────────────────────────────────
function TokenMetaCell({
  label,
  value,
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium leading-4 text-fg-muted">{label}</p>
      <p
        className="mt-0.5 truncate text-sm leading-5 text-fg tabular-nums"
        title={title}
      >
        {value}
      </p>
    </div>
  );
}

function TokenRow({
  token,
  onRevoke,
}: {
  token: ApiToken;
  onRevoke: (token: ApiToken) => void;
}) {
  const active = isActive(token);
  const expiresValue = token.expires_at
    ? `${formatAbsolute(token.expires_at)} · ${formatRelative(token.expires_at)}`
    : "永不过期";
  const lastUsedValue = token.last_used_at
    ? formatRelative(token.last_used_at)
    : "从未使用";
  const createdValue = formatRelative(token.created_at);

  return (
    <div className="group grid min-h-[72px] grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-4 gap-y-3 rounded-lg border border-border bg-surface px-4 py-3 transition-colors duration-instant hover:border-border-strong hover:bg-surface-2 sm:grid-cols-[minmax(220px,1fr)_5.5rem_11rem_2rem] lg:grid-cols-[minmax(240px,1fr)_5.5rem_11rem_7rem_2rem] xl:grid-cols-[minmax(240px,1fr)_5.5rem_11rem_7rem_5.75rem_2rem]">
      {/* Token icon + name */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 text-ember-text">
          <Key size={16} strokeWidth={1.75} />
        </div>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate font-medium leading-5 text-fg">{token.name}</p>
          </div>
          <p className="mt-0.5 truncate font-mono text-xs leading-4 text-fg-muted tabular-nums">
            {token.token_prefix}…
          </p>
        </div>
      </div>

      {/* Status */}
      <div className="flex items-center justify-self-start">
        <StatusBadge token={token} />
      </div>

      {/* Expiry */}
      <div className="hidden sm:block">
        <TokenMetaCell label="到期" value={expiresValue} />
      </div>

      {/* Last used */}
      <div className="hidden lg:block">
        <TokenMetaCell
          label="最后使用"
          value={lastUsedValue}
          title={token.last_used_at ? formatAbsolute(token.last_used_at) : undefined}
        />
      </div>

      {/* Created */}
      <div className="hidden xl:block">
        <TokenMetaCell
          label="创建"
          value={createdValue}
          title={formatAbsolute(token.created_at)}
        />
      </div>

      {/* Revoke action */}
      <div className="flex justify-end">
        {active && (
          <IconButton
            type="button"
            label={`撤销 ${token.name}`}
            variant="danger"
            onClick={() => onRevoke(token)}
          >
            <Trash2 size={15} strokeWidth={1.75} />
          </IconButton>
        )}
        {!active && <span aria-hidden className="h-8 w-8" />}
      </div>
    </div>
  );
}

// ─── empty state ──────────────────────────────────────────────────
function EmptyTokens({ onCreateClick }: { onCreateClick: () => void }) {
  return (
    <EmptyState
      testId="token-empty-state"
      icon={<Key size={32} strokeWidth={1.5} />}
      title="还没有 API token"
      description="锻造第一把 token，让 CLI 工具接入工坊，驱动你的创作流水线。"
      className="py-20"
      action={
        <Button
          type="button"
          onClick={onCreateClick}
          variant="forge"
          size="sm"
          iconLeft={<Plus size={16} strokeWidth={2} />}
          className="mt-3 rounded-[10px]"
        >
          锻造第一把 token
        </Button>
      }
    />
  );
}

// ─── main component ───────────────────────────────────────────────
export function ApiTokenSettings() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ApiToken | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const {
    data: tokens,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: API_TOKENS_QUERY_KEY,
    queryFn: listApiTokens,
    staleTime: 60_000,
  });

  const revokeMutation = useMutation({
    mutationFn: (token: ApiToken) => revokeApiToken(token.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: API_TOKENS_QUERY_KEY });
      setRevokeTarget(null);
      setRevokeError(null);
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError && err.status === 404) {
        setRevokeError("token 不存在或无权操作");
      } else {
        setRevokeError("撤销失败，请稍后再试");
      }
    },
  });

  function handleRevokeClick(token: ApiToken) {
    setRevokeTarget(token);
    setRevokeError(null);
    revokeMutation.reset();
  }

  function handleRevokeConfirm() {
    if (revokeTarget) revokeMutation.mutate(revokeTarget);
  }

  function handleRevokeCancel() {
    setRevokeTarget(null);
    setRevokeError(null);
    revokeMutation.reset();
  }

  return (
    <section>
      {/* Section header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-fg">
            API Tokens
          </h2>
          <p className="mt-1 text-sm text-fg-muted">
            用于 CLI 或脚本访问工坊 API。每把 token 只在创建时显示一次。
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setCreateOpen(true)}
          variant="forge"
          size="sm"
          iconLeft={<Plus size={15} strokeWidth={2} />}
          className="shrink-0 rounded-[10px]"
        >
          创建 token
        </Button>
      </div>

      <div className="mt-6">
        {isLoading && <TokenListLoading />}

        {isError && (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-error/25 bg-error/[0.07] px-4 py-8 text-center">
            <p className="text-sm text-error">加载失败，请重试。</p>
            <Button
              type="button"
              onClick={() => refetch()}
              variant="ghost"
              size="sm"
            >
              重新加载
            </Button>
          </div>
        )}

        {!isLoading && !isError && tokens && tokens.length === 0 && (
          <EmptyTokens onCreateClick={() => setCreateOpen(true)} />
        )}

        {!isLoading && !isError && tokens && tokens.length > 0 && (
          <div className="space-y-2">
            {tokens.map((token) => (
              <TokenRow key={token.id} token={token} onRevoke={handleRevokeClick} />
            ))}
          </div>
        )}
      </div>

      {/* Create dialog */}
      <CreateApiTokenDialog
        open={createOpen}
        onOpenChange={(open) => setCreateOpen(open)}
        onCreated={() => queryClient.invalidateQueries({ queryKey: API_TOKENS_QUERY_KEY })}
      />

      {/* Revoke alert */}
      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !revokeMutation.isPending) handleRevokeCancel();
        }}
        icon={<Trash2 size={20} strokeWidth={1.7} />}
        title={revokeTarget ? `撤销 token「${revokeTarget.name}」？` : "撤销 token？"}
        description="撤销后 CLI 立刻失效，无法恢复。如需重新接入，需创建新 token。"
        confirmLabel="确认撤销"
        pendingLabel="撤销中…"
        onConfirm={handleRevokeConfirm}
        isPending={revokeMutation.isPending}
        errorMessage={revokeError ?? undefined}
      />
    </section>
  );
}
