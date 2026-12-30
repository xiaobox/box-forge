import { Star } from "lucide-react";
import { useRef } from "react";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { KindSegmented } from "../../discover/components/KindSegmented";
import { SelectionToolbar } from "../../library/components/SelectionToolbar";
import { CollectionSidebar } from "../components/CollectionSidebar";
import { EmptyFavorites } from "../components/EmptyFavorites";
import { FavoritesGrid } from "../components/FavoritesGrid";
import { FavoritesSelectionBar } from "../components/FavoritesSelectionBar";
import { useFavoritesFeed } from "../hooks/useFavoritesFeed";
import { useFavoritesFilter } from "../hooks/useFavoritesFilter";
import { useFavoritesSelection } from "../hooks/useFavoritesSelection";
import { useMoveFavorite } from "../hooks/useMoveFavorite";

/**
 * 「我的收藏」页 —— 左侧收藏夹栏(URL ?c=)+ 右侧夹内 feed：
 * kind 大类筛选(URL ?kind=)+ 瀑布流(镜像 discover)+ 空状态。
 */
export function FavoritesPage() {
  const { kind, setKind, collectionId, setCollectionId } = useFavoritesFilter();
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useFavoritesFeed(kind, collectionId);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const items = data?.pages.flatMap((p) => p.items) ?? [];
  const visibleIds = items.map((item) => item.asset_id);
  const selection = useFavoritesSelection();
  const { moveBatch } = useMoveFavorite();

  useInfiniteScroll(
    sentinelRef,
    () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    },
    !!hasNextPage && !isFetchingNextPage,
    undefined,
    "1500px",
  );

  return (
    <div className="relative isolate min-h-[calc(100vh-64px)]">
      <div className="bg-bg/40 shadow-header-hairline backdrop-blur-sm">
        <div className="mx-auto flex max-w-[2160px] items-center justify-between gap-4 px-4 py-7 sm:px-8 xl:px-12">
          <div className="flex items-center gap-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-ember-500/15 text-ember-text">
              <Star size={18} strokeWidth={1.75} />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                · favorites
              </p>
              <h1 className="font-display text-xl font-bold tracking-tight text-fg">
                我的收藏
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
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
            <KindSegmented kind={kind} onChange={setKind} />
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-[2160px] gap-6 px-4 py-6 sm:px-8 xl:px-12">
        <aside className="w-52 shrink-0">
          <CollectionSidebar activeId={collectionId} onSelect={setCollectionId} />
        </aside>
        <div className="min-w-0 flex-1">
          {!isLoading && items.length === 0 ? (
            <EmptyFavorites hasFilter={kind !== "all" || collectionId !== undefined} />
          ) : (
            <FavoritesGrid items={items} selection={selection} />
          )}
          <div ref={sentinelRef} className="h-12" aria-hidden />
        </div>
      </div>
      {selection.selectionMode && (
        <FavoritesSelectionBar
          count={selection.selectedIds.size}
          capBlocked={selection.capBlocked}
          onMove={(cid) => {
            moveBatch({ assetIds: [...selection.selectedIds], collectionId: cid });
            selection.exitSelectionMode();
          }}
          onCancel={selection.exitSelectionMode}
        />
      )}
    </div>
  );
}
