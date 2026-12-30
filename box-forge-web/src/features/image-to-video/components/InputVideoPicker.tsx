import { useReferenceVideoMetadata } from "../../../shared/hooks/useReferenceVideoMetadata";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Check, Clock, FileVideo, Film, Library, X } from "lucide-react";
import {
  ForgeDialogContent,
  ForgeDialogDescription,
  ForgeDialogRoot,
  ForgeDialogTitle,
} from "../../../shared/components/forge";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { ForgeShimmer } from "../../../shared/loading";
import {
  getVideoDimensionError,
  getAssetDownloadUrl,
  listGeneratedVideoCandidates,
  uploadInputVideoAsset,
  type AssetVideoCandidate,
  type VideoInputConstraints,
} from "../api";

interface Props {
  selectedAssetId: string | null;
  onChange: (assetId: string | null) => void;
  slot?: {
    label: string;
    required: boolean;
    description?: string;
    min_pixels?: number | null;
    min_width?: number | null;
    min_height?: number | null;
    max_width?: number | null;
    max_height?: number | null;
    min_fps?: number | null;
    max_fps?: number | null;
  };
  /** wan2.7-videoedit 等编辑模型用：上报 <video> 真实时长（秒），供前端 2-10s
   *  软校验 + duration clamp 下发。移除 / 未选中视频时报 null。 */
  onDurationChange?: (seconds: number | null) => void;
}

const PAGE_SIZE = 24;

/**
 * 参考视频槽位 —— 单段视频上传，仅 Kling-O3（v3 Omni）/ wan2.7-r2v 等参考视频槽出现。
 * spec: 接口约定 §6.4
 *
 * 与 InputAssetPicker 平行，但：
 * - 接受 video/mp4 + video/quicktime，文件 ≤200MB
 * - 预览用 HTML5 <video controls>（用户上传完能就地预看一眼）
 * - 「从作品中选」恒显示（mirror InputAudioPicker「从语音作品选择」范式）——不加 prop
 *   开关，Kling-O3 / wan2.7-r2v 参考视频槽同享
 * - 不支持 ⌘V 粘贴（剪贴板视频罕见且文件大）
 */
export function InputVideoPicker({
  selectedAssetId,
  onChange,
  slot,
  onDurationChange,
}: Props) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeAssetIdRef = useRef(selectedAssetId);
  useLayoutEffect(() => {
    activeAssetIdRef.current = selectedAssetId;
  }, [selectedAssetId]);
  const dimensionConstraints = videoInputConstraintsFromSlot(slot);
  const referenceVideoCheck = useReferenceVideoMetadata(selectedAssetId, slot);

  const { data: previewData } = useQuery({
    queryKey: ["video-asset-preview", selectedAssetId],
    enabled: !!selectedAssetId,
    queryFn: async () => {
      if (!selectedAssetId) return null;
      return await getAssetDownloadUrl(selectedAssetId);
    },
  });
  const previewUrl = previewData?.download_url ?? null;

  async function handleFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const r = await uploadInputVideoAsset(file, dimensionConstraints);
      activeAssetIdRef.current = r.asset_id;
      onDurationChange?.(null);
      onChange(r.asset_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function clear() {
    activeAssetIdRef.current = null;
    onChange(null);
    onDurationChange?.(null);
    setError(null);
  }

  function pickGeneratedVideo(assetId: string) {
    // 更换视频时清掉旧时长。同一视频不会重新触发 onLoadedMetadata，保留之前的读数。
    if (shouldResetDurationOnPick(assetId, selectedAssetId)) {
      activeAssetIdRef.current = assetId;
      onDurationChange?.(null);
    }
    onChange(assetId);
    setError(null);
    setPickerOpen(false);
  }

  function handleLoadedMetadata(assetId: string, video: HTMLVideoElement) {
    if (activeAssetIdRef.current !== assetId) return;
    const dimensionError = getVideoDimensionError(
      video.videoWidth,
      video.videoHeight,
      dimensionConstraints,
    );
    if (dimensionError) {
      activeAssetIdRef.current = null;
      onDurationChange?.(null);
      onChange(null);
      setError(dimensionError);
      return;
    }
    setError(null);
    onDurationChange?.(video.duration || null);
  }

  return (
    <div className="flex flex-col gap-2">
      {slot && (
        // label / description 拆两行避免窄列压字 (spec 2026-05-26 P0 audit)
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-2xs text-fg-muted whitespace-nowrap">
            {slot.label}
            {slot.required && (
              <span
                className="inline-block h-1.5 w-1.5 rounded-full bg-ember-500"
                aria-label="必填"
                title="必填"
              />
            )}
          </span>
          {slot.description && (
            <span className="text-[10px] leading-snug text-fg-subtle">
              {slot.description}
            </span>
          )}
        </div>
      )}

      {selectedAssetId && previewUrl ? (
        <div className="group relative aspect-video overflow-hidden rounded-md bg-surface-3">
          <video
            src={previewUrl}
            controls
            preload="metadata"
            className="h-full w-full object-contain"
            onLoadedMetadata={(e) =>
              handleLoadedMetadata(selectedAssetId, e.currentTarget)
            }
          />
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
          disabled={uploading}
          title="点击 / 拖拽上传 MP4 / MOV"
          className="group flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-md bg-surface-3/30 text-sm text-fg-muted transition-colors duration-instant hover:bg-surface-3/55 hover:text-ember-text focus-visible:outline-none focus-visible:bg-surface-3/55 focus-visible:text-ember-text focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:opacity-60"
        >
          {uploading ? (
            <>
              <ForgeShimmer className="h-5 w-5 rounded-md" />
              <span>上传中…（视频文件大，请耐心等）</span>
            </>
          ) : (
            <>
              <FileVideo
                size={20}
                strokeWidth={1.5}
                className="opacity-60 transition-opacity duration-instant group-hover:opacity-100"
              />
              <span>点击 / 拖拽上传一段视频（MP4 / MOV，≤200MB）</span>
            </>
          )}
        </button>
      )}

      <div className="flex items-center justify-between gap-3 text-2xs text-fg-subtle">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="inline-flex items-center gap-1 transition-colors duration-instant hover:text-ember-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          <Library size={11} strokeWidth={1.75} />
          从作品中选
        </button>
        {error && (
          <span className="truncate text-error" role="alert">
            {error}
          </span>
        )}
      </div>

      {referenceVideoCheck.error && (
        <div className="flex items-start gap-2 text-2xs">
          <span className={referenceVideoCheck.checking ? "text-fg-subtle" : "text-error"}
            role={referenceVideoCheck.checking ? "status" : "alert"}>
            {referenceVideoCheck.error}
          </span>
          {referenceVideoCheck.canRetry && (
            <button type="button" onClick={() => { void referenceVideoCheck.retry(); }}
              className="shrink-0 text-ember-text underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40">
              重新检查
            </button>
          )}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          // 重置 input value 让用户能重选同名文件
          e.target.value = "";
        }}
      />

      {pickerOpen && (
        <GeneratedVideoPickerModal
          selectedAssetId={selectedAssetId}
          onClose={() => setPickerOpen(false)}
          onPick={pickGeneratedVideo}
        />
      )}
    </div>
  );
}

function videoInputConstraintsFromSlot(slot: Props["slot"]): VideoInputConstraints {
  return {
    minPixels: slot?.min_pixels,
    minWidth: slot?.min_width,
    minHeight: slot?.min_height,
    maxWidth: slot?.max_width,
    maxHeight: slot?.max_height,
  };
}

function GeneratedVideoPickerModal({
  selectedAssetId,
  onClose,
  onPick,
}: {
  selectedAssetId: string | null;
  onClose: () => void;
  onPick: (assetId: string) => void;
}) {
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ["assets", "generated-video-candidates"] as const,
      queryFn: ({ pageParam }) =>
        listGeneratedVideoCandidates({
          limit: PAGE_SIZE,
          cursor: pageParam,
        }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
      staleTime: 5 * 60 * 1000,
      refetchOnMount: "always",
    });
  const candidates = data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <ForgeDialogRoot
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <ForgeDialogContent size="xl" className="max-h-[80vh]">
        <ForgeDialogDescription className="sr-only">
          从已经生成的视频作品里选择一段参考视频。
        </ForgeDialogDescription>
        <div className="flex items-center px-4 pb-3 pl-4 pr-16 pt-4">
          <ForgeDialogTitle className="text-sm font-medium text-fg">
            从作品中选
          </ForgeDialogTitle>
        </div>
        <VideoModalScrollArea
          isLoading={isLoading}
          isEmpty={candidates.length === 0}
          hasNextPage={!!hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
        >
          <div className="flex flex-col gap-3">
            {candidates.map((candidate) => (
              <GeneratedVideoCandidateRow
                key={candidate.asset_id}
                candidate={candidate}
                isSelected={candidate.asset_id === selectedAssetId}
                onPick={() => onPick(candidate.asset_id)}
              />
            ))}
          </div>
        </VideoModalScrollArea>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}

function GeneratedVideoCandidateRow({
  candidate,
  isSelected,
  onPick,
}: {
  candidate: AssetVideoCandidate;
  isSelected: boolean;
  onPick: () => void;
}) {
  return (
    <div
      className={
        "rounded-md border p-3 transition-[background,border-color,box-shadow] duration-instant " +
        (isSelected
          ? "border-ember-500/55 bg-ember-500/[0.07] shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.10)]"
          : "border-border/80 bg-surface-2/45 hover:border-border-strong hover:bg-surface-2/65")
      }
    >
      <button
        type="button"
        disabled={isSelected}
        onClick={onPick}
        title={isSelected ? "当前已选" : "点击选择"}
        aria-label={`${isSelected ? "当前已选视频作品" : "选择视频作品"}：${candidate.prompt || "未命名视频"}`}
        className="group flex w-full items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-default"
      >
        <GeneratedVideoThumb candidate={candidate} isSelected={isSelected} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-relaxed text-fg">
            {candidate.prompt || "未命名视频"}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-2xs text-fg-subtle">
            {candidate.model_id && <span>{candidate.model_id}</span>}
            {candidate.duration_seconds != null && (
              <span className="inline-flex items-center gap-1">
                <Clock size={10} strokeWidth={1.8} />
                {formatVideoSeconds(candidate.duration_seconds)}
              </span>
            )}
            <span>{formatCandidateDate(candidate.created_at)}</span>
          </div>
        </div>
        {isSelected ? (
          <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-ember-500/35 bg-ember-500/12 px-2.5 text-xs font-medium text-ember-text">
            <Check size={13} strokeWidth={2.3} />
            当前已选
          </span>
        ) : (
          <span className="inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium text-fg-muted transition-colors duration-instant group-hover:border-ember-500/35 group-hover:bg-ember-500/[0.07] group-hover:text-ember-text">
            选择
          </span>
        )}
      </button>
    </div>
  );
}

function GeneratedVideoThumb({
  candidate,
  isSelected,
}: {
  candidate: AssetVideoCandidate;
  isSelected: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = !!candidate.thumbnail_url && !imgFailed;
  return (
    <span
      className={
        "mt-0.5 inline-flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md " +
        (isSelected ? "bg-ember-500/15 text-ember-text" : "bg-spark-500/12 text-spark-500")
      }
    >
      {showImage ? (
        <img
          src={candidate.thumbnail_url ?? undefined}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Film size={22} strokeWidth={1.5} />
      )}
    </span>
  );
}

function VideoModalScrollArea({
  isLoading,
  isEmpty,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  children,
}: {
  isLoading: boolean;
  isEmpty: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  useInfiniteScroll(
    sentinelRef,
    fetchMore,
    hasNextPage && !isFetchingNextPage,
    rootRef,
    "120px",
  );

  return (
    <div ref={rootRef} className="max-h-[60vh] overflow-y-auto p-4">
      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-sm text-fg-muted">
          加载中…
        </div>
      ) : isEmpty ? (
        <div className="flex items-center justify-center py-12 text-sm text-fg-muted">
          还没有可用的视频作品。先去视频生成出一段再回来。
        </div>
      ) : (
        <>
          {children}
          <div ref={sentinelRef} aria-hidden className="h-1" />
          {isFetchingNextPage && (
            <div className="mt-4 text-center text-2xs text-fg-subtle">
              加载更多…
            </div>
          )}
          {!hasNextPage && (
            <div className="mt-4 text-center text-2xs text-fg-subtle">
              到底了
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 「从作品中选」pick 一个候选视频前是否需要清空已读到的旧 duration。
 *  仅当挑的是与当前不同的一段视频时才清；同 id 重选保留(export 供单测直接
 *  验证——modal 里同 id 候选行天然 disabled,UI 层点击路径不可达)。 */
export function shouldResetDurationOnPick(
  pickedAssetId: string,
  currentAssetId: string | null,
): boolean {
  return pickedAssetId !== currentAssetId;
}

function formatVideoSeconds(seconds: number): string {
  return `${Math.round(seconds)} 秒`;
}

function formatCandidateDate(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
