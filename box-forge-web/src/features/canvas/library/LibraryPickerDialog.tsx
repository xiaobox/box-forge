import { useInfiniteQuery } from "@tanstack/react-query";
import { AudioLines, FileText, LibraryBig, RotateCcw } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Button,
  ForgeDialogBody,
  ForgeDialogContent,
  ForgeDialogHeader,
  ForgeDialogRoot,
  Skeleton,
} from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { formatDuration } from "../../../lib/formatDuration";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { userMessage } from "../../../lib/userMessage";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { listLibrary } from "../api";
import type { CanvasLibraryItem, LibraryTab, Media } from "../types";
import { LIBRARY_TABS } from "./libraryTabs";

const PAGE_SIZE = 40;
const LOAD_FAILED = "作品没加载出来，检查网络后重试";
const LOCKED_NOTE = "这个节点已有连线，只能换同类作品；要换类型请先断开连线。";

interface ItemProps {
  item: CanvasLibraryItem;
  current: boolean;
  onPick: () => void;
}

function CurrentMark() {
  return (
    <span className="absolute left-1.5 top-1.5 rounded-sm bg-ember-500 px-1.5 py-0.5 text-2xs font-medium text-fg-on-ember">
      当前
    </span>
  );
}

/**
 * 图像 / 视频 / 数字人：方格里完整显示（不裁切，四周 surface-2 留边），与选进画布后卡片上的样子一致，
 * 全景、超长图、图集也认得出。卡片图 > 缩略图 > 原图，后端已按这个顺序回退。
 */
function VisualItem({ item, current, onPick }: ItemProps) {
  const name = item.prompt || "未命名作品";
  return (
    <button
      type="button"
      aria-label={name}
      aria-current={current || undefined}
      title={name}
      onClick={onPick}
      className={cx(
        "relative aspect-square overflow-hidden rounded-md border bg-surface-2 transition-[border-color,box-shadow] duration-instant hover:border-ember-500/60 hover:shadow-elev-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
        current ? "border-ember-500/70 ring-2 ring-ember-500/15" : "border-border",
      )}
    >
      {item.preview_url && (
        <img
          src={item.preview_url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-contain"
        />
      )}
      {current && <CurrentMark />}
      {item.duration_seconds != null && (
        <span className="tabular absolute bottom-1.5 right-1.5 rounded-sm bg-bg/80 px-1.5 py-0.5 text-2xs text-fg">
          {formatDuration(item.duration_seconds)}
        </span>
      )}
    </button>
  );
}

/** 语音 / 文本：一行（文本先显示正文摘要、提示词在下面小字；语音显示提示词与时长）。 */
function RowItem({ item, current, onPick }: ItemProps) {
  const Icon = item.media === "audio" ? AudioLines : FileText;
  const name = item.prompt || "未命名作品";
  return (
    <button
      type="button"
      aria-label={name}
      aria-current={current || undefined}
      onClick={onPick}
      className={cx(
        "flex w-full items-start gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors duration-instant hover:border-ember-500/60 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
        current ? "border-ember-500/70 bg-surface-2" : "border-border bg-surface",
      )}
    >
      <Icon size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-fg-subtle" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 whitespace-pre-line break-words text-sm leading-relaxed text-fg">
          {item.text_excerpt || name}
        </span>
        {item.text_excerpt && <span className="mt-0.5 block truncate text-2xs text-fg-subtle">{name}</span>}
      </span>
      {current && <span className="shrink-0 text-2xs font-medium text-ember-text">当前</span>}
      {item.duration_seconds != null && (
        <span className="tabular shrink-0 text-2xs text-fg-muted">{formatDuration(item.duration_seconds)}</span>
      )}
    </button>
  );
}

interface BodyProps {
  lockedMedia: Media | null;
  lockedNote: string | null;
  currentAssetId: string | null;
  initialTab: LibraryTab | null;
  onPick: (item: CanvasLibraryItem) => void;
}

const TAB_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);

function PickerBody({ lockedMedia, lockedNote, currentAssetId, initialTab, onPick }: BodyProps) {
  const allowed = (media: Media) => lockedMedia === null || media === lockedMedia;
  const enabledTabs = LIBRARY_TABS.filter((entry) => allowed(entry.media)).map((entry) => entry.tab);
  // 换作品时先打开节点当前类型所在的页签；不可选（被连线锁住）时退到第一个能选的
  const [tab, setTab] = useState<LibraryTab>(() =>
    initialTab && enabledTabs.includes(initialTab) ? initialTab : (enabledTabs[0] ?? LIBRARY_TABS[0].tab),
  );
  const tabList = useRef<HTMLDivElement>(null);
  // 与 Radix Tabs 相同的键盘行为：左右方向键在可选页签间移动（到头绕回）、Home / End 到两端，移到就切换
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!TAB_KEYS.has(event.key) || enabledTabs.length === 0) return;
    event.preventDefault();
    const at = enabledTabs.indexOf(tab);
    const next =
      event.key === "Home"
        ? enabledTabs[0]
        : event.key === "End"
          ? enabledTabs[enabledTabs.length - 1]
          : enabledTabs[(at + (event.key === "ArrowRight" ? 1 : -1) + enabledTabs.length) % enabledTabs.length];
    setTab(next);
    tabList.current?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
  };
  const query = useInfiniteQuery({
    queryKey: [...QUERY_KEYS.canvasLibrary.key, tab],
    queryFn: ({ pageParam }) => listLibrary({ tab, cursor: pageParam ?? undefined, limit: PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    staleTime: 30_000,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const active = LIBRARY_TABS.find((entry) => entry.tab === tab) ?? LIBRARY_TABS[0];
  const visual = active.media === "image" || active.media === "video";
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  // 下一页没拉到时停下自动加载（哨兵还在视口里会立刻再触发、失败循环），改由底部「重试」手动继续；与画布侧栏同一口径
  useInfiniteScroll(
    sentinel,
    () => void query.fetchNextPage(),
    !!query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError,
    scroller,
  );
  const tabIdPrefix = useId();
  const Item = visual ? VisualItem : RowItem;

  return (
    <ForgeDialogBody className="space-y-4">
      <ForgeDialogHeader
        icon={<LibraryBig size={18} strokeWidth={1.75} />}
        title="从作品库选择"
        description="只列出你自己的作品；选用已有作品不会重新生成。"
      />
      <div ref={tabList} role="tablist" aria-label="作品类型" className="flex gap-1 border-b border-border">
        {LIBRARY_TABS.map((entry) => (
          <button
            key={entry.tab}
            id={`${tabIdPrefix}-${entry.tab}`}
            data-tab={entry.tab}
            type="button"
            role="tab"
            aria-selected={tab === entry.tab}
            tabIndex={tab === entry.tab ? 0 : -1}
            disabled={!allowed(entry.media)}
            onClick={() => setTab(entry.tab)}
            onKeyDown={onTabKeyDown}
            className={cx(
              "-mb-px border-b-2 px-3 py-2 text-sm transition-colors duration-instant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-not-allowed disabled:opacity-40",
              tab === entry.tab ? "border-ember-500 font-medium text-fg" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {lockedMedia && lockedNote && <p className="text-xs text-fg-subtle">{lockedNote}</p>}
      <div
        ref={scroller}
        role="tabpanel"
        aria-labelledby={`${tabIdPrefix}-${tab}`}
        className="forge-scroll-thin max-h-[60vh] min-h-48 overflow-y-auto pr-1"
      >
        {query.isPending ? (
          <div role="status" aria-label="作品加载中" className={visual ? "grid grid-cols-4 gap-2" : "space-y-2"}>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className={visual ? "aspect-square rounded-md" : "h-14 rounded-md"} />
            ))}
          </div>
        ) : query.isError && items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <p className="text-sm text-fg-muted">{userMessage(query.error, LOAD_FAILED)}</p>
            <Button size="sm" variant="ghost" iconLeft={<RotateCcw size={13} />} onClick={() => void query.refetch()}>
              重试
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-12 text-center">
            <p className="text-sm font-medium text-fg-muted">这里还没有作品</p>
            <p className="text-xs text-fg-subtle">{active.empty}</p>
          </div>
        ) : (
          <div className={visual ? "grid grid-cols-4 gap-2" : "space-y-2"}>
            {items.map((item) => (
              <Item
                key={item.asset_id}
                item={item}
                current={item.asset_id === currentAssetId}
                onPick={() => onPick(item)}
              />
            ))}
          </div>
        )}
        {query.isFetchingNextPage && (
          <p role="status" className="py-3 text-center text-2xs text-fg-subtle">
            正在加载更多…
          </p>
        )}
        {query.isFetchNextPageError && (
          <div className="py-3 text-center">
            <Button size="sm" variant="ghost" iconLeft={<RotateCcw size={13} />} onClick={() => void query.fetchNextPage()}>
              没加载完，重试
            </Button>
          </div>
        )}
        <div ref={sentinel} aria-hidden />
      </div>
    </ForgeDialogBody>
  );
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 节点已有连线时只能换同类作品。 */
  lockedMedia?: Media | null;
  /** lockedMedia 时的说明；默认说「已有连线只能换同类」，给生成节点选附件时传 null 不说。 */
  lockedNote?: string | null;
  /** 换作品时标出当前用的是哪一件。 */
  currentAssetId?: string | null;
  /** 先打开的页签（换作品时 = 节点当前作品的类型）；不给就是第一个能选的。 */
  initialTab?: LibraryTab | null;
  onPick: (item: CanvasLibraryItem) => void;
}

/**
 * 统一的作品选择弹窗（spec §6.2 资源库；差异第 5 条加「文本」页签）。内容随弹窗关闭卸载：
 * 每次打开重新按 initialTab 选页签（不给或不可选时退到第一个能选的）。
 */
export function LibraryPickerDialog({
  open,
  onOpenChange,
  lockedMedia = null,
  lockedNote = LOCKED_NOTE,
  currentAssetId = null,
  initialTab = null,
  onPick,
}: Props) {
  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent size="xl">
        <PickerBody
          lockedMedia={lockedMedia}
          lockedNote={lockedNote}
          currentAssetId={currentAssetId}
          initialTab={initialTab}
          onPick={(item) => {
            onPick(item);
            onOpenChange(false);
          }}
        />
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
