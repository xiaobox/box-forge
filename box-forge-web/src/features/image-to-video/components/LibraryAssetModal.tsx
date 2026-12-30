import { useCallback, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { listReferenceImageCandidates, type ReferenceImageCandidate } from "../api";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import {
  Button,
  ForgeDialogContent,
  ForgeDialogDescription,
  ForgeDialogRoot,
  ForgeDialogTitle,
} from "../../../shared/components/forge";
import {
  type ImageInputConstraints,
  imageConstraintBadges,
  validateImageMetadata,
} from "../lib/imageUploadLimits";

interface Props {
  /** 单选（一次最多挑 1 张）还是多选；多选时上限由 maxPick 决定。 */
  mode: "single" | "multi";
  /** 多选模式下还能挑几张；single 模式下传 1。 */
  maxPick: number;
  /** 当前模型的参考图约束；不符合约束的历史作品不可选。 */
  constraints?: ImageInputConstraints;
  onClose: () => void;
  onPick: (assetIds: string[]) => void;
}

const PAGE_SIZE = 36;

/**
 * 共享的「从作品中选」弹窗。单图 picker 与多图 picker 都通过这里挑历史
 * 图片，UI 完全一致 —— 唯一差异是 single 模式选 1 张就关闭，multi 模式
 * 让用户多选并显式点确认。
 *
 * 候选始终只取当前用户 kind=text_to_image 的输出（视频不能当图片参考）。
 * 后端一次返回 asset_id + 缩略图预览 URL，避免打开 modal 后 N 次 download-url。
 */
export function LibraryAssetModal({ mode, maxPick, constraints = {}, onClose, onPick }: Props) {
  const {
    data,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["assets", "reference-candidates"] as const,
    queryFn: ({ pageParam }) =>
      listReferenceImageCandidates({
        limit: PAGE_SIZE,
        cursor: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    staleTime: 5 * 60 * 1000,
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const constraintBadges = imageConstraintBadges(constraints);

  const candidates = data?.pages.flatMap((p) => p.items) ?? [];

  function blockedReason(candidate: ReferenceImageCandidate): string | null {
    return validateImageMetadata(
      {
        mimeType: candidate.mime_type,
        sizeBytes: candidate.size_bytes,
        width: candidate.width,
        height: candidate.height,
      },
      constraints,
      "这张图",
    );
  }

  function blockedBadge(reason: string): string {
    if (reason.includes("只支持")) return "格式";
    if (reason.includes("不能超过")) return "太大";
    if (reason.includes("宽高")) return "尺寸";
    if (reason.includes("比例")) return "比例";
    return "不可选";
  }

  function toggle(candidate: ReferenceImageCandidate) {
    const blocked = blockedReason(candidate);
    if (blocked) {
      setError(blocked);
      return;
    }
    setError(null);
    const id = candidate.asset_id;
    if (mode === "single") {
      onPick([id]);
      onClose();
      return;
    }
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= maxPick) return prev;
      return [...prev, id];
    });
  }

  // 父层条件挂载即 open=true，关闭统一走 onOpenChange → onClose。
  // ForgeDialogContent（Radix Dialog）自带 Portal / 遮罩 / ESC / 点外关 /
  // focus-trap / 锁滚，原手搓那套全部由它接管。
  return (
    <ForgeDialogRoot
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <ForgeDialogContent size="xl" className="max-h-[80vh]">
        <ForgeDialogDescription className="sr-only">
          从历史作品里挑选图片作为参考。
        </ForgeDialogDescription>
        <div className="flex items-center px-4 pb-3 pl-4 pr-16 pt-4">
          <ForgeDialogTitle className="text-sm font-medium text-fg">
            从作品中选
            {mode === "multi" && (
              <>
                {" · 还可选 "}
                <span className="tabular text-ember-text">
                  {maxPick - selected.length}
                </span>
                {" 张"}
              </>
            )}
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
        <ModalScrollArea
          isLoading={isLoading}
          isEmpty={candidates.length === 0}
          hasNextPage={!!hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
        >
          <div className="grid grid-cols-4 gap-3 sm:grid-cols-5 md:grid-cols-6">
            {candidates.map((candidate) => {
              const id = candidate.asset_id;
              const sel = selected.includes(id);
              const blocked = blockedReason(candidate);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggle(candidate)}
                  aria-disabled={!!blocked}
                  title={blocked ?? "可选"}
                  className={
                    "relative aspect-square overflow-hidden rounded-md transition-all duration-instant " +
                    (blocked
                      ? "opacity-45 ring-1 ring-error/30"
                      : sel
                        ? "ring-2 ring-ember-500 ring-offset-2 ring-offset-surface"
                        : "ring-1 ring-transparent hover:ring-border-strong/60")
                  }
                >
                  <Thumb candidate={candidate} />
                  {blocked && (
                    <div className="absolute left-1 top-1 rounded bg-error/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {blockedBadge(blocked)}
                    </div>
                  )}
                  {sel && mode === "multi" && (
                    <div className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-ember-500 font-mono text-[10px] font-bold text-fg-on-ember">
                      {selected.indexOf(id) + 1}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </ModalScrollArea>
        {mode === "multi" && (
          <div className="flex items-center justify-end gap-2 px-4 pt-3 pb-4">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              variant="forge"
              size="sm"
              disabled={selected.length === 0}
              onClick={() => {
                onPick(selected);
                onClose();
              }}
            >
              添加 {selected.length || ""}
            </Button>
          </div>
        )}
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}

/**
 * Modal 内滚动区 + 底部 sentinel：sentinel 进入容器视口时拉下一页。
 * 抽出来独立组件以方便用 useRef 持有 root 元素。
 */
function ModalScrollArea({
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
  children: React.ReactNode;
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
          还没有可用的图片。先去图片生成那边出几张再回来。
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

function Thumb({ candidate }: { candidate: ReferenceImageCandidate }) {
  return (
    <img
      src={candidate.preview_url}
      alt=""
      loading="lazy"
      decoding="async"
      className="h-full w-full object-cover"
    />
  );
}
