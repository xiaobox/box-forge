import { useCallback, useMemo, useRef, useState } from "react";
import { AssetCard } from "../components/AssetCard";
import { BatchDeleteDialog } from "../components/BatchDeleteDialog";
import { EmptyLibrary } from "../components/EmptyLibrary";
import { FloatingActionBar } from "../components/FloatingActionBar";
import { LibraryFilters } from "../components/LibraryFilters";
import { LibraryHeader } from "../components/LibraryHeader";
import { SelectionToolbar } from "../components/SelectionToolbar";
import { ForgeShimmer } from "../../../shared/loading";
import { BackToTop, Tag } from "../../../shared/components/forge";
import { useEntranceStagger } from "../../../shared/hooks/useEntranceStagger";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { useBatchDeleteAssets } from "../hooks/useBatchDeleteAssets";
import { useLibraryProjectFacets } from "../hooks/useLibraryProjectFacets";
import { useLibraryQuery } from "../hooks/useLibraryQuery";
import { useLibrarySelection } from "../hooks/useLibrarySelection";
import { useLibraryViewMode } from "../hooks/useLibraryViewMode";
import { LibraryViewToggle } from "../components/LibraryViewToggle";
import { ApiError } from "../../../lib/api";
import type { AssetKind, GenerationKind } from "../../../lib/types";
import { useAuthStore } from "../../auth/store";

function mapBatchError(err: unknown): string {
  if (err instanceof ApiError && err.status === 422) return "选择数量超出上限(100 个),请减少后重试";
  return "批量删除失败,请稍后再试";
}

function assetKindForGeneration(kind: GenerationKind): AssetKind {
  if (kind === "text_to_speech") return "audio";
  if (kind === "text_generation") return "text";
  if (kind === "text_to_image") return "image";
  return "video";
}

// 约一屏内的卡片走 eager + fetchpriority=high 抢跑;其余维持 lazy。
const FIRST_SCREEN_EAGER = 10;

export function LibraryPage() {
  // 文本作品只在画布里产生：开通了画布才给「文本」分类与「来源」一组
  const canvasEnabled = useAuthStore((s) => s.user?.canvas_enabled === true);
  const {
    kindFilter,
    setKindFilter,
    dateFilter,
    setDateFilter,
    projectId,
    setProjectId,
    sourceFilter,
    setSourceFilter,
    isLoading,
    isPlaceholderData,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    generations,
    filtered,
    assetEntries,
    totalAssets,
  } = useLibraryQuery({ allowText: canvasEnabled, allowCanvasSource: canvasEnabled });

  const { data: projectFacets } = useLibraryProjectFacets();
  const selection = useLibrarySelection();
  const { viewMode, setViewMode } = useLibraryViewMode();
  const batchDelete = useBatchDeleteAssets();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const visibleIds = useMemo(
    () => assetEntries.map((e) => e.assetId),
    [assetEntries],
  );

  // 卡片入场 stagger:两个视图各自跟踪批次(翻页新批从该批起算,8 档封顶)
  const singleDelayFor = useEntranceStagger(
    assetEntries.length,
    assetEntries[0]?.assetId,
  );
  const groupedDelayFor = useEntranceStagger(filtered.length, filtered[0]?.id);

  // sentinel：进入视口 → 拉下一页
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  // 1500px rootMargin：sentinel 距 viewport 底部还有 ~1.5 屏就开始 fetch
  useInfiniteScroll(
    sentinelRef,
    fetchMore,
    !!hasNextPage && !isFetchingNextPage,
    undefined,
    "1500px",
  );

  const selectedArray = useMemo(() => [...selection.selectedIds], [selection.selectedIds]);
  const assetMetaById = useMemo(
    () =>
      new Map(
        assetEntries.map(({ assetId, generation, assetPreview }) => [
          assetId,
          {
            assetId,
            kind: assetPreview?.kind ?? assetKindForGeneration(generation.kind),
            favoriteCount: assetPreview?.favorite_count ?? 0,
          },
        ]),
      ),
    [assetEntries],
  );
  const selectedAssets = useMemo(
    () =>
      selectedArray.map(
        (assetId) =>
          assetMetaById.get(assetId) ?? {
            assetId,
            kind: null,
          },
      ),
    [assetMetaById, selectedArray],
  );

  const handleConfirmDelete = useCallback(() => {
    batchDelete.mutate(selectedArray, {
      onSuccess: () => {
        setConfirmOpen(false);
        selection.exitSelectionMode();
      },
    });
  }, [batchDelete, selectedArray, selection]);

  const errorMessage = batchDelete.isError ? mapBatchError(batchDelete.error) : undefined;

  return (
    <div className="relative isolate min-h-[calc(100vh-64px)]">
      <LibraryHeader
        isLoading={isLoading}
        totalAssets={totalAssets}
        generationCount={filtered.length}
        actions={
          <>
            {viewMode === "single" && (
              <SelectionToolbar
                selectionMode={selection.selectionMode}
                selectedCount={selection.selectedIds.size}
                capBlocked={selection.capBlocked}
                visibleIds={visibleIds}
                isAllVisibleSelected={selection.isAllVisibleSelected(visibleIds)}
                onEnter={selection.enterSelectionMode}
                onExit={selection.exitSelectionMode}
                onSelectAllVisible={() => selection.selectAllVisible(visibleIds)}
                onDeselectAllVisible={() => selection.deselectAllVisible(visibleIds)}
              />
            )}
            <LibraryViewToggle
              viewMode={viewMode}
              onChange={setViewMode}
              disabled={selection.selectionMode}
            />
          </>
        }
      />

      <LibraryFilters
        kindFilter={kindFilter}
        setKindFilter={setKindFilter}
        dateFilter={dateFilter}
        setDateFilter={setDateFilter}
        projectId={projectId}
        setProjectId={setProjectId}
        projects={projectFacets ?? []}
        showText={canvasEnabled}
        sourceFilter={sourceFilter}
        setSourceFilter={setSourceFilter}
        showSource={canvasEnabled}
      />

      {/* Content */}
      <div className="mx-auto max-w-[2160px] px-4 py-8 sm:px-8 lg:py-12 xl:px-12">
        {error && (
          <div className="rounded-md border border-error/40 bg-error/10 px-4 py-3">
            <Tag variant="error">加载失败：{(error as Error).message}</Tag>
          </div>
        )}

        {isLoading && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <ForgeShimmer
                key={i}
                className="aspect-square rounded-xl"
                style={{ animationDelay: `${i * 60}ms` }}
              />
            ))}
          </div>
        )}

        {!isLoading && !error && filtered.length === 0 && (
          <EmptyLibrary
            hasAnyData={generations.length > 0}
            kindFilter={kindFilter}
            sourceFilter={sourceFilter}
            hasOtherFilters={dateFilter !== "all" || projectId !== null}
            onResetFilters={() => {
              setKindFilter("all");
              setDateFilter("all");
              setProjectId(null);
              setSourceFilter("all");
            }}
          />
        )}

        {filtered.length > 0 && (
          <>
            <div
              className={
                "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 transition-opacity duration-medium ease-move " +
                // 成组视图用更大的间距,给堆叠卡的叠层(最深探出 24px)留出空间且不压邻卡;
                // 单件视图保持紧凑 gap-4。
                (viewMode === "grouped" ? "gap-8 " : "gap-4 ") +
                (isPlaceholderData ? "pointer-events-none opacity-40" : "opacity-100")
              }
              aria-busy={isPlaceholderData || undefined}
            >
              {viewMode === "single"
                ? assetEntries.map(({ assetId, generation, assetPreview }, i) => (
                    <div
                      key={assetId}
                      data-asset-id={assetId}
                      className="forge-rise"
                      style={
                        {
                          "--rise-delay": `${singleDelayFor(i)}ms`,
                          contentVisibility: "auto",
                          containIntrinsicSize: "auto 320px 320px",
                        } as React.CSSProperties
                      }
                    >
                      <AssetCard
                        assetId={assetId}
                        generationId={generation.id}
                        modelId={generation.model_id}
                        prompt={generation.prompt}
                        createdAt={generation.created_at}
                        kind={generation.kind}
                        params={generation.params}
                        assetPreview={assetPreview}
                        siblingAssetIds={generation.output_asset_ids}
                        inputAssetIds={generation.input_asset_ids}
                        selectionMode={selection.selectionMode}
                        isSelected={selection.selectedIds.has(assetId)}
                        onToggleSelected={selection.toggleSelected}
                        eagerFirstScreen={i < FIRST_SCREEN_EAGER}
                      />
                    </div>
                  ))
                : filtered.map((generation, i) => {
                    const coverId = String(generation.output_asset_ids[0]);
                    const coverPreview = generation.output_assets?.find(
                      (a) => a.asset_id === coverId,
                    );
                    return (
                      <div
                        key={generation.id}
                        data-asset-id={coverId}
                        className="forge-rise"
                        style={
                          {
                            "--rise-delay": `${groupedDelayFor(i)}ms`,
                            // 成组卡的堆叠叠层探出卡片(进 grid gap)。content-visibility:auto
                            // 会隐式施加 contain:paint,等同 overflow:clip,会把探出部分裁掉
                            // → 叠层不可见。成组只 ~数十张卡,放弃这点滚动优化换叠层可见。
                            // (单件视图无叠层,保留 content-visibility 优化。)
                          } as React.CSSProperties
                        }
                      >
                        <AssetCard
                          assetId={coverId}
                          generationId={generation.id}
                          modelId={generation.model_id}
                          prompt={generation.prompt}
                          createdAt={generation.created_at}
                          kind={generation.kind}
                          params={generation.params}
                          assetPreview={coverPreview}
                          siblingAssetIds={generation.output_asset_ids}
                          inputAssetIds={generation.input_asset_ids}
                          stackCount={generation.output_asset_ids.length}
                          inlineDeletable={false}
                          eagerFirstScreen={i < FIRST_SCREEN_EAGER}
                        />
                      </div>
                    );
                  })}
            </div>

            {/* sentinel + footer：分页用，不挡 empty / loading 状态 */}
            <div ref={sentinelRef} aria-hidden className="h-1" />
            {isFetchingNextPage && (
              <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <ForgeShimmer
                    key={i}
                    className="aspect-square rounded-xl"
                    style={{ animationDelay: `${i * 60}ms` }}
                  />
                ))}
              </div>
            )}
            {!hasNextPage && (
              <p className="mt-8 text-center text-2xs text-fg-subtle">
                到底了 · 共 {viewMode === "single" ? `${totalAssets} 件` : `${filtered.length} 组`}
              </p>
            )}
          </>
        )}
      </div>

      <FloatingActionBar
        visible={selection.selectionMode}
        selectedCount={selection.selectedIds.size}
        capBlocked={selection.capBlocked}
        onDelete={() => setConfirmOpen(true)}
        onCancel={selection.exitSelectionMode}
      />

      <BatchDeleteDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open) batchDelete.reset();
        }}
        selectedAssets={selectedAssets}
        onConfirm={handleConfirmDelete}
        isPending={batchDelete.isPending}
        errorMessage={errorMessage}
      />

      <BackToTop />
    </div>
  );
}
