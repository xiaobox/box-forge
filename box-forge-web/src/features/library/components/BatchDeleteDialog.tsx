import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { FileText, ImageOff, Music, Star } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../shared/components/forge";
import type { AssetKind } from "../../../lib/types";

export interface BatchDeleteAsset {
  assetId: string;
  kind?: AssetKind | null;
  /** 被收藏次数（含同事的收藏）。>0 时缩略图打星标并计入汇总警告。 */
  favoriteCount?: number;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedAssets: BatchDeleteAsset[];
  onConfirm: () => void;
  isPending: boolean;
  errorMessage?: string;
}

/** 单次最多展示的缩略图数 — 超出折成「+M 更多」chip,避免 dialog 高度爆。 */
const MAX_THUMBS = 24;

export function BatchDeleteDialog({
  open,
  onOpenChange,
  selectedAssets,
  onConfirm,
  isPending,
  errorMessage,
}: Props) {
  const total = selectedAssets.length;
  const shown = selectedAssets.slice(0, MAX_THUMBS);
  const overflow = Math.max(0, total - MAX_THUMBS);
  // 按全量算(不是只算 shown)——折叠进「+M 更多」的收藏作品同样要被警告覆盖。
  const favoritedTotal = selectedAssets.filter((a) => (a.favoriteCount ?? 0) > 0).length;

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-bg/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(640px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-fg-subtle/20 bg-surface-2 p-6 shadow-elev-3 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <AlertDialog.Title className="text-base font-semibold text-fg">
            确定永久删除 {total} 个作品？
          </AlertDialog.Title>

          {/* 缩略图网格 — 8 列 desktop / 4 列 mobile, 80×80 固定 */}
          <div
            className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8"
            role="list"
            aria-label="待删除作品预览"
          >
            {shown.map((asset) => (
              <BatchDeleteThumb key={asset.assetId} asset={asset} />
            ))}
            {overflow > 0 && (
              <div
                role="listitem"
                className="flex aspect-square items-center justify-center rounded-md border border-fg-subtle/20 bg-surface-2 text-xs font-medium text-fg-muted"
              >
                +{overflow} 更多
              </div>
            )}
          </div>

          {favoritedTotal > 0 && (
            <p className="mt-4 flex items-start gap-2 rounded-md border border-ember-500/40 bg-ember-500/10 px-3 py-2 text-xs leading-relaxed text-ember-text">
              <Star size={13} strokeWidth={1.75} fill="currentColor" className="mt-0.5 shrink-0" />
              <span>
                <strong className="font-semibold">其中 {favoritedTotal} 个已被收藏</strong>
                （含同事的收藏），删除后将一并从收藏页消失。
              </span>
            </p>
          )}

          <AlertDialog.Description className="mt-4 text-[12px] leading-relaxed text-fg-muted">
            将永久释放对应的对象存储,<strong className="font-semibold text-fg">无法恢复</strong>。
          </AlertDialog.Description>

          {errorMessage && (
            <p
              role="alert"
              className="mt-3 rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-error"
            >
              {errorMessage}
            </p>
          )}

          <div className="mt-6 flex items-center justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                disabled={isPending}
                className="rounded-full px-4 py-2 text-xs font-medium text-fg-muted transition-colors hover:text-fg disabled:opacity-50 focus-visible:outline-none focus-visible:underline"
              >
                取消
              </button>
            </AlertDialog.Cancel>
            {/*
              注意:这里**不**包 AlertDialog.Action — Action 会在 onClick 后立即关 dialog,
              与父层 optimistic update 抢跑(会看到一闪而过的 dialog re-open)。
              用普通 Button(danger 变体,接口约定 Destructive 规范:透明 + error
              描边,不用红色填充),onConfirm 触发 mutation,由父层在 onSuccess 通过
              onOpenChange(false) 收尾。
            */}
            <Button
              variant="danger"
              size="sm"
              onClick={onConfirm}
              loading={isPending}
              className="rounded-full"
            >
              {isPending ? "删除中…" : `永久删除 ${total} 个`}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/**
 * 单个待删除预览格。语音（audio）/ 文本（text）资产没有缩略图，直接展示对应占位；
 * 图片 / 视频缩略图请求失败时再落到通用占位。
 */
function BatchDeleteThumb({ asset }: { asset: BatchDeleteAsset }) {
  const [failed, setFailed] = useState(false);
  const isAudio = asset.kind === "audio";
  const isText = asset.kind === "text";
  const favorited = (asset.favoriteCount ?? 0) > 0;
  return (
    <div
      role="listitem"
      className="relative aspect-square overflow-hidden rounded-md border border-fg-subtle/20 bg-bg"
    >
      {favorited && (
        <span
          data-testid="batch-delete-favorited-badge"
          aria-label="已被收藏"
          className="pointer-events-none absolute right-1 top-1 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full bg-bg/70 text-ember-text backdrop-blur-sm"
        >
          <Star size={10} strokeWidth={1.75} fill="currentColor" />
        </span>
      )}
      {isText ? (
        <div aria-label="文本作品" className="flex h-full w-full items-center justify-center text-fg-subtle">
          <FileText size={18} strokeWidth={1.6} />
        </div>
      ) : isAudio ? (
        <div
          aria-label="音频作品"
          className="flex h-full w-full items-center justify-center text-fg-subtle"
        >
          <Music size={18} strokeWidth={1.6} />
        </div>
      ) : failed ? (
        <div
          aria-hidden
          className="flex h-full w-full items-center justify-center text-fg-subtle"
        >
          <ImageOff size={16} strokeWidth={1.5} />
        </div>
      ) : (
        <img
          src={`/api/v1/assets/${asset.assetId}/thumb`}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
