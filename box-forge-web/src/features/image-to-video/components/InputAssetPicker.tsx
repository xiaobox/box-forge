import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useReferenceImageMetadata } from "../../../shared/hooks/useReferenceImageMetadata";
import { referenceImagePreviewSource } from "../../../shared/hooks/referenceImageMetadata";
import { Library, Upload, X } from "lucide-react";
import { extractImageFromClipboard } from "../../../lib/clipboardImage";
import { getAssetDownloadUrl, uploadInputAsset } from "../api";
import {
  type ImageInputConstraints,
  imageAcceptAttribute,
  imageConstraintBadges,
  validateImageFile,
} from "../lib/imageUploadLimits";
import { AssetLightbox } from "./AssetLightbox";
import { LibraryAssetModal } from "./LibraryAssetModal";

interface Props {
  selectedAssetId: string | null;
  onChange: (assetId: string | null) => void;
  uploadFn?: (file: File, opts?: ImageInputConstraints) => Promise<{ asset_id: string }>;
  accept?: string;
  slot?: {
    label: string;
    required: boolean;
    description?: string;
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
 * 单图参考图槽位 —— 工作台素材区形态：去外层卡片，header inline，
 * 槽位即控件（点击/拖拽即上传），Library 走 modal 圆钮触发。
 * 必填用右上角 ember 圆点（对应 forge motif 的"已点火"暗示）。
 */
export function InputAssetPicker({
  selectedAssetId,
  onChange,
  uploadFn,
  accept,
  slot,
}: Props) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLib, setShowLib] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: previewData } = useQuery({
    queryKey: ["asset-preview", selectedAssetId],
    enabled: !!selectedAssetId,
    queryFn: async () => {
      if (!selectedAssetId) return null;
      return await getAssetDownloadUrl(selectedAssetId);
    },
  });

  const constraints: ImageInputConstraints = {
    maxBytes: slot?.maxBytes,
    maxBytesSource: slot?.maxBytesSource,
    allowedMimeTypes: slot?.allowedMimeTypes,
    minWidth: slot?.minWidth,
    minHeight: slot?.minHeight,
    maxWidth: slot?.maxWidth,
    maxHeight: slot?.maxHeight,
    minAspectRatio: slot?.minAspectRatio,
    maxAspectRatio: slot?.maxAspectRatio,
  };
  const imageCheck = useReferenceImageMetadata(selectedAssetId, previewData?.mime_type, constraints);
  const previewUrl = referenceImagePreviewSource(previewData?.mime_type, previewData?.download_url ?? null, imageCheck.metadata?.preview_data_url);
  const previewThumbUrl = previewData?.mime_type === "image/tiff" ? previewUrl : previewData?.thumbnail_url ?? previewUrl;
  const constraintBadges = imageConstraintBadges(constraints);
  const fileAccept = accept ?? imageAcceptAttribute(constraints);

  // 「已点火」庆祝瞬间：assetId 从空 → 有值 / 从 A → B 时触发一次 ember 闪烁。
  // 用 flashKey 重挂 div 强制重启 CSS 动画（同 className 不会重新触发）。
  const prevAssetIdRef = useRef<string | null>(selectedAssetId);
  const [flashKey, setFlashKey] = useState(0);
  useEffect(() => {
    if (selectedAssetId && selectedAssetId !== prevAssetIdRef.current) {
      setFlashKey((k) => k + 1);
    }
    prevAssetIdRef.current = selectedAssetId;
  }, [selectedAssetId]);

  async function handleFile(file: File) {
    try {
      if (uploadFn) await validateImageFile(file, constraints);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const r = uploadFn ? await uploadFn(file, constraints) : await uploadInputAsset(file, constraints, {queryClient});
      onChange(r.asset_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function clear() {
    onChange(null);
    setError(null);
  }

  return (
    <div className="flex flex-col gap-2">
      {slot && (
        // label / description 拆两行避免窄列压字 (spec 2026-05-26 P0 audit)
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
      )}

      {selectedAssetId && imageCheck.error ? <div role="status" className="rounded-md bg-surface-2 px-3 py-3 text-xs text-fg-muted">{imageCheck.error}{imageCheck.canRetry && <button type="button" className="ml-2 text-ember-text" onClick={() => void imageCheck.retry()}>重新检查</button>}<button type="button" className="ml-2" onClick={clear}>清除</button></div> : selectedAssetId && previewThumbUrl ? (
        <div
          key={flashKey}
          className={`group relative aspect-video overflow-hidden rounded-md bg-surface-3 ${flashKey > 0 ? "ember-flash" : ""}`}
        >
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
            title="点击放大预览"
            aria-label="放大预览"
          >
            <img
              src={previewThumbUrl}
              alt="input"
              loading="lazy"
              decoding="async"
              className="h-full w-full object-contain"
            />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              clear();
            }}
            className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-bg/70 text-fg-muted opacity-0 transition-opacity duration-instant group-hover:opacity-100 hover:bg-error/40 hover:text-error"
            title="清除"
            aria-label="清除"
          >
            <X size={12} strokeWidth={2} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) handleFile(f);
          }}
          onPaste={(e) => {
            const f = extractImageFromClipboard(e.clipboardData);
            if (!f) return;
            e.preventDefault();
            // picker 聚焦时 ⌘V 只进这个槽，不让全局 handler 再抢首空位
            // —— 否则首帧 / 尾帧两个 picker 会被同一次粘贴各塞一张
            e.stopPropagation();
            handleFile(f);
          }}
          disabled={uploading}
          title="点击 / 拖拽 / 粘贴 ⌘V 上传"
          className="group flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-md bg-surface-3/30 text-sm text-fg-muted transition-colors duration-instant hover:bg-surface-3/55 hover:text-ember-text focus-visible:outline-none focus-visible:bg-surface-3/55 focus-visible:text-ember-text focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:opacity-60"
        >
          <Upload
            size={20}
            strokeWidth={1.5}
            className="opacity-60 transition-opacity duration-instant group-hover:opacity-100"
          />
          <span>
            {uploading ? (
              "上传中…"
            ) : (
              <>
                点击 / 拖拽 / 粘贴
                <kbd className="ml-1.5 rounded bg-surface-3/70 px-1 py-px text-[10px] font-mono text-fg-subtle">
                  ⌘V
                </kbd>
              </>
            )}
          </span>
        </button>
      )}

      <div className="flex items-center justify-between gap-3 text-2xs text-fg-subtle">
        <button
          type="button"
          onClick={() => setShowLib(true)}
          className="inline-flex items-center gap-1 transition-colors duration-instant hover:text-ember-text"
        >
          <Library size={11} strokeWidth={1.75} />
          从作品中选
        </button>
        {error && <span className="truncate text-error">{error}</span>}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={fileAccept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          // 重置 input value 让用户能重选同名文件
          e.target.value = "";
        }}
      />

      {showLib && (
        <LibraryAssetModal
          mode="single"
          maxPick={1}
          constraints={constraints}
          onClose={() => setShowLib(false)}
          onPick={(ids) => {
            if (ids[0]) onChange(ids[0]);
          }}
        />
      )}

      <AssetLightbox
        open={showPreview && !!previewUrl}
        onOpenChange={setShowPreview}
        url={previewUrl}
      />
    </div>
  );
}
