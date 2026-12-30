import { useCallback, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Check, Clock, FileAudio, Library, Music2, X } from "lucide-react";
import { formatDuration } from "../../../lib/formatDuration";
import {
  ForgeDialogContent,
  ForgeDialogDescription,
  ForgeDialogRoot,
  ForgeDialogTitle,
} from "../../../shared/components/forge";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { ForgeShimmer } from "../../../shared/loading";
import { formatImageBytes } from "../lib/imageUploadLimits";
import {
  getAssetDownloadUrl,
  listGeneratedAudioCandidates,
  readAudioFileMetadata,
  uploadInputAudioAsset,
  type AudioFileMetadata,
  type GeneratedAudioCandidate,
} from "../api";

interface Props {
  selectedAssetId: string | null;
  onChange: (assetId: string | null) => void;
  uploadFn?: (file: File, metadata?: AudioFileMetadata) => Promise<{ asset_id: string }>;
  accept?: string;
  helpText?: string;
  enableGeneratedAudioPick?: boolean;
  candidateConstraints?: AudioCandidateConstraints;
}

const DEFAULT_AUDIO_ACCEPT =
  "audio/wav,audio/x-wav,audio/mpeg,audio/mp3,audio/x-m4a,audio/mp4,audio/aac,audio/ogg,audio/x-ms-wma,.wav,.mp3,.wma,.m4a,.aac,.ogg";
const DEFAULT_AUDIO_MAX_BYTES = 100 * 1024 * 1024;
const PAGE_SIZE = 24;
const AUDIO_MIME_LABELS: Record<string, string> = {
  "audio/wav": "WAV",
  "audio/x-wav": "WAV",
  "audio/mpeg": "MP3",
  "audio/mp3": "MP3",
  "audio/x-m4a": "M4A",
  "audio/mp4": "M4A",
  "audio/aac": "AAC",
  "audio/ogg": "OGG",
  "audio/x-ms-wma": "WMA",
};

export interface AudioCandidateConstraints {
  allowedMimeTypes?: readonly string[];
  maxBytes?: number;
  minDurationSeconds?: number;
  maxDurationSeconds?: number;
}

export function InputAudioPicker({
  selectedAssetId,
  onChange,
  uploadFn = uploadInputAudioAsset,
  accept = DEFAULT_AUDIO_ACCEPT,
  helpText,
  enableGeneratedAudioPick = false,
  candidateConstraints = {},
}: Props) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: previewData } = useQuery({
    queryKey: ["audio-asset-preview", selectedAssetId],
    enabled: !!selectedAssetId,
    queryFn: async () => {
      if (!selectedAssetId) return null;
      return await getAssetDownloadUrl(selectedAssetId);
    },
  });
  const previewUrl = previewData?.download_url ?? null;
  const resolvedHelpText =
    helpText ??
    `点击 / 拖拽上传音频（WAV / MP3 / M4A / AAC / OGG，≤${formatImageBytes(candidateConstraints.maxBytes ?? DEFAULT_AUDIO_MAX_BYTES)}）`;

  async function handleFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      if (candidateConstraints.maxBytes != null && file.size > candidateConstraints.maxBytes) {
        throw new Error(
          `音频不能超过 ${formatImageBytes(candidateConstraints.maxBytes)}（当前 ${formatImageBytes(file.size)}）`,
        );
      }
      const metadata = await readAudioFileMetadata(file);
      const duration = metadata.durationSeconds;
      if (
        (candidateConstraints.minDurationSeconds != null &&
          duration < candidateConstraints.minDurationSeconds) ||
        (candidateConstraints.maxDurationSeconds != null &&
          duration > candidateConstraints.maxDurationSeconds)
      ) {
        throw new Error(
          `当前音频 ${formatDuration(duration)}；请裁剪或更换为 ${formatDurationRange(candidateConstraints)} 的音频`,
        );
      }
      const r = await uploadFn(file, metadata);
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

  function pickGeneratedAudio(assetId: string) {
    onChange(assetId);
    setError(null);
    setPickerOpen(false);
  }

  return (
    <div className="flex flex-col gap-2">
      {selectedAssetId && previewUrl ? (
        <div className="group relative rounded-md bg-surface-3/40 p-3">
          <audio src={previewUrl} controls preload="metadata" className="w-full" />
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
          title="点击 / 拖拽上传音频"
          className="group flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-md bg-surface-3/30 text-sm text-fg-muted transition-colors duration-instant hover:bg-surface-3/55 hover:text-ember-text focus-visible:outline-none focus-visible:bg-surface-3/55 focus-visible:text-ember-text focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:opacity-60"
        >
          {uploading ? (
            <>
              <ForgeShimmer className="h-5 w-5 rounded-md" />
              <span>上传中…</span>
            </>
          ) : (
            <>
              <FileAudio
                size={20}
                strokeWidth={1.5}
                className="opacity-60 transition-opacity duration-instant group-hover:opacity-100"
              />
              <span>{resolvedHelpText}</span>
            </>
          )}
        </button>
      )}

      {enableGeneratedAudioPick && (
        <div className="text-2xs text-fg-subtle">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1 transition-colors duration-instant hover:text-ember-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            <Library size={11} strokeWidth={1.75} />
            从语音作品选择
          </button>
        </div>
      )}

      {error && (
        <div
          className="w-full whitespace-normal break-words rounded-md border border-error/25 bg-error/[0.07] px-3 py-2 text-xs leading-relaxed text-error"
          role="alert"
        >
          {error}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = "";
        }}
      />

      {enableGeneratedAudioPick && pickerOpen && (
        <GeneratedAudioPickerModal
          selectedAssetId={selectedAssetId}
          constraints={candidateConstraints}
          onClose={() => setPickerOpen(false)}
          onPick={pickGeneratedAudio}
        />
      )}
    </div>
  );
}

function GeneratedAudioPickerModal({
  selectedAssetId,
  constraints,
  onClose,
  onPick,
}: {
  selectedAssetId: string | null;
  constraints: AudioCandidateConstraints;
  onClose: () => void;
  onPick: (assetId: string) => void;
}) {
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ["assets", "generated-audio-candidates"] as const,
      queryFn: ({ pageParam }) =>
        listGeneratedAudioCandidates({
          limit: PAGE_SIZE,
          cursor: pageParam,
        }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
      staleTime: 5 * 60 * 1000,
      refetchOnMount: "always",
    });
  const [error, setError] = useState<string | null>(null);
  const candidates = data?.pages.flatMap((p) => p.items) ?? [];
  const constraintBadges = audioConstraintBadges(constraints);

  function blockedReason(candidate: GeneratedAudioCandidate): string | null {
    const allowed = constraints.allowedMimeTypes;
    if (allowed?.length && !allowed.includes(candidate.mime_type)) {
      return "这段语音格式不支持数字人，需 WAV / MP3 / M4A / AAC";
    }
    if (constraints.maxBytes != null && candidate.size_bytes > constraints.maxBytes) {
      return `这段语音不能超过 ${formatImageBytes(constraints.maxBytes)}（当前 ${formatImageBytes(candidate.size_bytes)}）`;
    }
    const duration = candidate.duration_seconds;
    if (
      duration != null &&
      ((constraints.minDurationSeconds != null && duration < constraints.minDurationSeconds) ||
        (constraints.maxDurationSeconds != null && duration > constraints.maxDurationSeconds))
    ) {
      return `这段语音时长需要在 ${formatDurationRange(constraints)} 之间（当前 ${formatDuration(duration)}）`;
    }
    return null;
  }

  function pick(candidate: GeneratedAudioCandidate) {
    const blocked = blockedReason(candidate);
    if (blocked) {
      setError(blocked);
      return;
    }
    onPick(candidate.asset_id);
  }

  return (
    <ForgeDialogRoot
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <ForgeDialogContent size="xl" className="max-h-[80vh]">
        <ForgeDialogDescription className="sr-only">
          从已经生成的语音作品里选择一段音频。
        </ForgeDialogDescription>
        <div className="flex items-center px-4 pb-3 pl-4 pr-16 pt-4">
          <ForgeDialogTitle className="text-sm font-medium text-fg">
            从语音作品选择
            {constraintBadges.map((badge) => (
              <span
                key={badge}
                className="ml-2 rounded bg-surface-3/60 px-1.5 py-px font-mono text-[10px] text-fg-subtle"
              >
                {badge}
              </span>
            ))}
          </ForgeDialogTitle>
        </div>
        {error && (
          <div className="mx-4 mb-2 rounded-md border border-error/25 bg-error/[0.07] px-3 py-2 text-xs leading-relaxed text-error">
            {error}
          </div>
        )}
        <AudioModalScrollArea
          isLoading={isLoading}
          isEmpty={candidates.length === 0}
          hasNextPage={!!hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
        >
          <div className="flex flex-col gap-3">
            {candidates.map((candidate) => {
              const blocked = blockedReason(candidate);
              const isSelected = candidate.asset_id === selectedAssetId;
              return (
                <GeneratedAudioCandidateRow
                  key={candidate.asset_id}
                  candidate={candidate}
                  blocked={blocked}
                  isSelected={isSelected}
                  onPick={() => pick(candidate)}
                />
              );
            })}
          </div>
        </AudioModalScrollArea>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}

function GeneratedAudioCandidateRow({
  candidate,
  blocked,
  isSelected,
  onPick,
}: {
  candidate: GeneratedAudioCandidate;
  blocked: string | null;
  isSelected: boolean;
  onPick: () => void;
}) {
  return (
    <div
      className={
        "rounded-md border p-3 transition-[background,border-color,box-shadow] duration-instant " +
        (blocked
          ? "border-error/25 bg-error/[0.025]"
          : isSelected
            ? "border-ember-500/55 bg-ember-500/[0.07] shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.10)]"
            : "border-border/80 bg-surface-2/45 hover:border-border-strong hover:bg-surface-2/65")
      }
    >
      <button
        type="button"
        disabled={!!blocked || isSelected}
        onClick={onPick}
        title={blocked ?? (isSelected ? "当前已选" : "点击选择")}
        aria-label={`${blocked ? "不可用语音作品" : isSelected ? "当前已选语音作品" : "选择语音作品"}：${candidate.prompt || "未命名语音"}`}
        className="group flex w-full items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-default"
      >
        <span
          className={
            "mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md " +
            (isSelected
              ? "bg-ember-500/15 text-ember-text"
              : "bg-spark-500/12 text-spark-500")
          }
        >
          <Music2 size={16} strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-medium leading-relaxed text-fg">
            {candidate.prompt || "未命名语音"}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-2xs text-fg-subtle">
            <span>{candidate.model_id}</span>
            <span className="inline-flex items-center gap-1">
              <Clock size={10} strokeWidth={1.8} />
              {formatDuration(candidate.duration_seconds)}
            </span>
            <span>{formatCandidateDate(candidate.created_at)}</span>
          </div>
        </div>
        {blocked ? (
          <span className="inline-flex h-7 shrink-0 items-center rounded-md border border-error/25 bg-error/[0.06] px-2.5 text-xs font-medium text-error">
            不可用
          </span>
        ) : isSelected ? (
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
      <audio
        src={candidate.download_url}
        controls
        preload="metadata"
        className="mt-3 w-full"
      />
      {blocked && (
        <p className="mt-2 rounded-md bg-error/[0.06] px-2 py-1.5 text-2xs text-error">
          {blocked}
        </p>
      )}
    </div>
  );
}

function AudioModalScrollArea({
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
          还没有可用的语音作品。先去语音生成出一段再回来。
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

function audioConstraintBadges(constraints: AudioCandidateConstraints): string[] {
  const badges: string[] = [];
  const allowed = constraints.allowedMimeTypes;
  if (allowed?.length) {
    const labels = Array.from(new Set(allowed.map((mime) => AUDIO_MIME_LABELS[mime] ?? mime)));
    badges.push(labels.join("/"));
  }
  if (constraints.maxBytes != null) badges.push(`≤${formatImageBytes(constraints.maxBytes)}`);
  if (constraints.minDurationSeconds != null || constraints.maxDurationSeconds != null) {
    badges.push(formatDurationRange(constraints));
  }
  return badges;
}

function formatDurationRange(constraints: AudioCandidateConstraints): string {
  const min = constraints.minDurationSeconds;
  const max = constraints.maxDurationSeconds;
  if (min != null && max != null) return `${formatDuration(min)}-${formatDuration(max)}`;
  if (min != null) return `不少于 ${formatDuration(min)}`;
  if (max != null) return `不超过 ${formatDuration(max)}`;
  return "允许范围";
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
