import { useMemo, useState } from "react";
import { DiscoverCard } from "../../discover/components/DiscoverCard";
import { DiscoverLightbox } from "../../discover/components/DiscoverLightbox";
import { assignDiscoverColumns } from "../../discover/galleryLayout";
import { useColumnCount } from "../../discover/hooks/useColumnCount";
import { useEntranceStagger } from "../../../shared/hooks/useEntranceStagger";
import type { DiscoverItem } from "../../discover/types";
import type { FavoriteItem } from "../types";

interface Selection {
  selectionMode: boolean;
  selectedIds: ReadonlySet<string>;
  toggleSelected: (id: string) => void;
}

/** 收藏瀑布流 —— 完全镜像 Discover 的最短列分桶 + DiscoverCard/DiscoverLightbox。 */
export function FavoritesGrid({
  items,
  selection,
}: {
  items: FavoriteItem[];
  selection?: Selection;
}) {
  const cols = useColumnCount();
  const columnAssignment = useMemo(
    () => assignDiscoverColumns(items, cols),
    [items, cols],
  );
  // 卡片入场 stagger:翻页新批从该批起算 delay(批内 8 档封顶)
  const delayFor = useEntranceStagger(items.length, items[0]?.asset_id);
  const [openItem, setOpenItem] = useState<DiscoverItem | null>(null);
  const selectionMode = selection?.selectionMode ?? false;

  return (
    <>
      <div className="flex items-start gap-2">
        {columnAssignment.map((bucket, ci) => (
          <div
            key={ci}
            data-discover-masonry-column
            className="flex min-w-0 flex-1 flex-col gap-2"
          >
            {bucket.map(({ item, idx }) => {
              const selected = selection?.selectedIds.has(item.asset_id) ?? false;
              return (
                <div
                  key={item.asset_id}
                  className="forge-rise"
                  style={
                    {
                      "--rise-delay": `${delayFor(idx)}ms`,
                      contentVisibility: "auto",
                      containIntrinsicSize: "auto 260px 330px",
                    } as React.CSSProperties
                  }
                >
                  <DiscoverCard
                    item={item}
                    onOpen={setOpenItem}
                    selectionMode={selectionMode}
                    isSelected={selected}
                    onToggleSelected={selection?.toggleSelected}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {openItem && (
        <DiscoverLightbox
          item={openItem}
          onClose={() => setOpenItem(null)}
        />
      )}
    </>
  );
}
