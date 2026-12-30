import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useReferenceImageMetadata } from "../../../shared/hooks/useReferenceImageMetadata";
import { referenceImagePreviewSource } from "../../../shared/hooks/referenceImageMetadata";
import { ImagePlus, Library, X } from "lucide-react";
import { extractImagesFromClipboard } from "../../../lib/clipboardImage";
import { ForgeShimmer } from "../../../shared/loading";
import { getAssetDownloadUrl, prepareInputImageUploads } from "../api";
import { useFlashOnNew } from "../hooks/useFlashOnNew";
import {
  type ImageInputConstraints,
  imageAcceptAttribute,
  imageConstraintBadges,
} from "../lib/imageUploadLimits";
import { AssetLightbox } from "./AssetLightbox";
import { LibraryAssetModal } from "./LibraryAssetModal";

interface Props {
  /** 当前已选 assetIds，长度 = slot.max_count；空槽位为 null。 */
  selectedAssetIds: (string | null)[];
  /** 整槽切片更新（保持长度=max_count）。 */
  onChange: (next: (string | null)[]) => void;
  slot: {
    label: string;
    required: boolean;
    description?: string;
    maxCount: number;
    maxBytes?: number | null;
    maxBytesSource?: "model" | "platform";
    allowedMimeTypes?: string[];
    minWidth?: number | null;
    minHeight?: number | null;
    maxWidth?: number | null;
    maxHeight?: number | null;
    minAspectRatio?: number | null;
    maxAspectRatio?: number | null;
  };
}

/**
 * 多图参考图槽位 —— 与 InputAssetPicker 同形态的工作台素材区：
 * inline header、一字排开的占位槽（空 = 上传，已填 = 缩略图 + hover 删除），
 * 尾部一个 Library 圆钮触发 modal。整体只剩色阶 + 圆角，不再有外层卡 / tab。
 */
export function MultiAssetPicker({ selectedAssetIds, onChange, slot }: Props) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLib, setShowLib] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filled = selectedAssetIds.filter((x): x is string => Boolean(x));
  const remaining = slot.maxCount - filled.length;
  const constraints: ImageInputConstraints = {
    maxBytes: slot.maxBytes,
    maxBytesSource: slot.maxBytesSource,
    allowedMimeTypes: slot.allowedMimeTypes,
    minWidth: slot.minWidth,
    minHeight: slot.minHeight,
    maxWidth: slot.maxWidth,
    maxHeight: slot.maxHeight,
    minAspectRatio: slot.minAspectRatio,
    maxAspectRatio: slot.maxAspectRatio,
  };
  const constraintBadges = imageConstraintBadges(constraints);
  const fileAccept = imageAcceptAttribute(constraints);

  const flashIds = useFlashOnNew(selectedAssetIds);

  async function ingestFiles(files: File[]) {
    if (remaining <= 0 || files.length === 0) return;
    const accepted = files.slice(0, remaining);
    setError(null);
    setUploading(true);
    try {
      const ids: string[] = [];
      const uploads = await prepareInputImageUploads(accepted.map((file) => ({file, constraints})), {queryClient});
      for (const upload of uploads) {
        const r = await upload();
        ids.push(r.asset_id);
      }
      appendIds(ids);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function appendIds(newIds: string[]) {
    const next = [...selectedAssetIds];
    for (const id of newIds) {
      const slotIdx = next.findIndex((x) => x == null);
      if (slotIdx === -1) break;
      next[slotIdx] = id;
    }
    onChange(next);
  }

  function removeAt(idx: number) {
    // 删第 idx 个非空 → 把剩下的往前压（保持已选连续在前）
    const list = filled.filter((_, i) => i !== idx);
    const next: (string | null)[] = [
      ...list,
      ...Array(slot.maxCount - list.length).fill(null),
    ];
    onChange(next);
  }

  function clearAll() {
    onChange(Array(slot.maxCount).fill(null));
    setError(null);
  }

  // 渲染数据：filled 在前，剩余位用 null 占位。点空位 = 上传。
  const cells: Array<{ id: string | null; key: string }> = [
    ...filled.map((id) => ({ id, key: id })),
    ...Array(remaining)
      .fill(null)
      .map((_, i) => ({ id: null as string | null, key: `empty-${i}` })),
  ];

  return (
    <div
      className="flex flex-col gap-2"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const fs = Array.from(e.dataTransfer.files);
        if (fs.length) ingestFiles(fs);
      }}
      onPaste={(e) => {
        const fs = extractImagesFromClipboard(e.clipboardData);
        if (fs.length === 0) return;
        e.preventDefault();
        // picker 聚焦时 ⌘V 只进这个 picker，让全局 handler 不重复填别的 slot
        e.stopPropagation();
        ingestFiles(fs);
      }}
    >
      {/* label 与 description 拆两行:label 永远不挤(spec 2026-05-26 P0 audit:
         之前 flex justify-between 在窄列下把 "参考图" 压成 3 行单字)。 */}
      <div className="flex flex-col gap-1">
        <span className="inline-flex flex-wrap items-center gap-1.5 text-2xs text-fg-muted">
          {slot.label}
          {slot.required && (
            <span
              className="inline-block h-1.5 w-1.5 rounded-full bg-ember-500"
              aria-label="必填"
              title="必填"
            />
          )}
          <span className="ml-1 font-mono text-[10px] text-fg-subtle">
            {filled.length}/{slot.maxCount}
          </span>
          {constraintBadges.map((badge) => (
            <span
              key={badge}
              className="rounded bg-surface-3/60 px-1.5 py-px font-mono text-[10px] text-fg-subtle"
            >
              {badge}
            </span>
          ))}
        </span>
        {slot.description && (
          <span className="text-[10px] leading-snug text-fg-subtle">
            {slot.description}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {cells.map((cell, idx) =>
          cell.id ? (
            <FilledCell
              key={cell.key}
              assetId={cell.id}
              constraints={constraints}
              flash={flashIds.has(cell.id)}
              onRemove={() => removeAt(idx)}
            />
          ) : (
            <EmptyCell
              key={cell.key}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            />
          ),
        )}
      </div>

      <div className="flex items-center justify-between gap-3 text-2xs text-fg-subtle">
        <button
          type="button"
          onClick={() => setShowLib(true)}
          disabled={remaining <= 0 || uploading}
          className="inline-flex items-center gap-1 transition-colors duration-instant hover:text-ember-text disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Library size={11} strokeWidth={1.75} />
          从作品中选
        </button>
        <span className="truncate">
          {error ? (
            <span className="text-error">{error}</span>
          ) : uploading ? (
            "上传中…"
          ) : null}
        </span>
        {filled.length > 0 && (
          <button
            type="button"
            onClick={clearAll}
            className="transition-colors duration-instant hover:text-fg"
          >
            清空
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={fileAccept}
        multiple
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length) ingestFiles(fs);
          e.target.value = "";
        }}
      />

      {showLib && (
        <LibraryAssetModal
          mode="multi"
          maxPick={remaining}
          constraints={constraints}
          onClose={() => setShowLib(false)}
          onPick={(ids) => appendIds(ids)}
        />
      )}
    </div>
  );
}

function FilledCell({
  assetId,
  constraints,
  flash,
  onRemove,
}: {
  assetId: string;
  constraints: ImageInputConstraints;
  flash: boolean;
  onRemove: () => void;
}) {
  const { data } = useQuery({
    queryKey: ["asset-download-url", assetId],
    queryFn: () => getAssetDownloadUrl(assetId),
  });
  const imageCheck = useReferenceImageMetadata(assetId, data?.mime_type, constraints);
  const url = referenceImagePreviewSource(data?.mime_type, data?.download_url ?? null, imageCheck.metadata?.preview_data_url);
  const thumbUrl = data?.mime_type === "image/tiff" ? url : data?.thumbnail_url ?? url;
  const [showPreview, setShowPreview] = useState(false);
  return (
    <>
      <div
        className={`group relative h-20 w-20 overflow-hidden rounded-md bg-surface-3 ${flash ? "ember-flash" : ""}`}
      >
        {imageCheck.error ? <div role="status" className="p-1 text-2xs text-fg-muted">{imageCheck.error}{imageCheck.canRetry && <button type="button" className="text-ember-text" onClick={() => void imageCheck.retry()}>重新检查</button>}</div> : thumbUrl ? (
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
            title="点击放大预览"
            aria-label="放大预览"
          >
            <img
              src={thumbUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          </button>
        ) : (
          <ForgeShimmer className="h-full w-full rounded-none" />
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-bg/80 text-fg-muted opacity-0 transition-opacity duration-instant group-hover:opacity-100 hover:bg-error/30 hover:text-error"
          title="移除"
          aria-label="移除"
        >
          <X size={11} strokeWidth={2} />
        </button>
      </div>
      <AssetLightbox
        open={showPreview && !!url}
        onOpenChange={setShowPreview}
        url={url}
      />
    </>
  );
}

function EmptyCell({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group flex h-20 w-20 items-center justify-center rounded-md bg-surface-3/30 text-fg-subtle transition-colors duration-instant hover:bg-surface-3/55 hover:text-ember-text focus-visible:outline-none focus-visible:bg-surface-3/55 focus-visible:text-ember-text focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:opacity-50"
      title="点击 / 拖拽 / 粘贴 ⌘V 上传"
      aria-label="点击 / 拖拽 / 粘贴上传"
    >
      <ImagePlus
        size={18}
        strokeWidth={1.5}
        className="opacity-50 transition-opacity duration-instant group-hover:opacity-100"
      />
    </button>
  );
}
