import { LayoutTemplate, PanelLeftClose, Plus, RotateCcw } from "lucide-react";
import { useCallback, useRef, useState, type MouseEvent, type Ref } from "react";
import { Link, useMatch, useNavigate } from "react-router-dom";
import { Button, ConfirmDialog, IconButton, SearchInput, Skeleton } from "../../../shared/components/forge";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { cx } from "../../../shared/components/forge/utils";
import { userMessage } from "../../../lib/userMessage";
import { useCanvasSidebarList } from "../hooks/useCanvasList";
import { useDeleteCanvas } from "../hooks/useCanvasMutations";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { CANVAS_TITLE_MAX } from "../lib/nodeNames";
import type { CanvasListItem } from "../types";
import { CreateCanvasDialog } from "./CreateCanvasDialog";
import { SidebarRow } from "./SidebarRow";

/** 删除确认关上后焦点去哪：某一行的链接、侧栏「新建画布」，或不指定（交还弹层默认）。 */
type FocusAfterDelete = { rowId: string } | "create" | null;

/**
 * 画布侧栏：本人画布列表（只显示名称），名称搜索、置顶、更多操作（spec §9.2 / PRD §5.2）。顶部「模版库」回首页并定位到模版库区（第 4 批）。
 * 删除确认放在侧栏这一层：删掉的行会卸载，「删的是正在打开的画布就回首页」与删除后的焦点去向都要在不会卸载的地方处理。
 */
export function CanvasSidebar({
  onCollapse,
  collapseButtonRef,
  variant = "inline",
}: {
  /** 常驻时收起侧栏；抽屉里关掉抽屉。带上点击事件：外壳据此决定交接焦点时显不显示焦点环。 */
  onCollapse: (event: MouseEvent) => void;
  /** 外壳展开侧栏后把焦点交给「收起侧栏」。 */
  collapseButtonRef?: Ref<HTMLButtonElement>;
  /** 常驻（宽屏左栏）或抽屉（窄屏，由 CanvasShell 套在左侧弹层里）：只有外框不同，内容一样。 */
  variant?: "inline" | "drawer";
}) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const q = useDebouncedValue(query.trim(), 250);
  const list = useCanvasSidebarList(q);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const sentinel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement>(null);
  // 下一页没拉到时停下自动加载（否则哨兵还在视口里会立刻再触发、失败循环），改由底部「重试」手动继续
  useInfiniteScroll(
    sentinel,
    () => void list.fetchNextPage(),
    !!list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError,
    scroller,
  );

  const links = useRef(new Map<string, HTMLAnchorElement>());
  const createButton = useRef<HTMLButtonElement>(null);
  const registerLink = useCallback((id: string, el: HTMLAnchorElement | null) => {
    if (el) links.current.set(id, el);
    else links.current.delete(id);
  }, []);

  const remove = useDeleteCanvas();
  const navigate = useNavigate();
  const openCanvas = useMatch("/canvas/:canvasId");
  const [deleteTarget, setDeleteTarget] = useState<CanvasListItem | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const focusAfterDelete = useRef<FocusAfterDelete>(null);

  function requestDelete(item: CanvasListItem) {
    remove.reset();
    // 取消时焦点回到这一行
    focusAfterDelete.current = { rowId: item.id };
    setDeleteTarget(item);
    setDeleteOpen(true);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    const index = items.findIndex((it) => it.id === id);
    const neighbor = items[index + 1] ?? items[index - 1] ?? null;
    remove.mutate(id, {
      onSuccess: () => {
        focusAfterDelete.current = neighbor ? { rowId: neighbor.id } : "create";
        if (openCanvas?.params.canvasId === id) navigate("/canvas");
        setDeleteOpen(false);
      },
    });
  }

  function placeFocusAfterDelete(event: Event) {
    const next = focusAfterDelete.current;
    focusAfterDelete.current = null;
    const el = next === "create" ? createButton.current : next ? links.current.get(next.rowId) : null;
    if (!el) return;
    event.preventDefault();
    el.focus();
  }

  return (
    <aside
      // 抽屉的对话框标题已经叫「画布侧栏」，里面不再重复同名标签
      aria-label={variant === "drawer" ? undefined : "画布侧栏"}
      className={cx(
        "w-64 shrink-0 flex-col",
        variant === "drawer" ? "flex h-full" : "flex border-r border-border bg-surface/40",
      )}
    >
      {/* 第一行与编辑页顶栏同高（48），分隔线对齐；「收起侧栏」在最左格，与首页、编辑页的「展开侧栏」同一位置 */}
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-4 lg:px-8">
        <IconButton ref={collapseButtonRef} size="sm" label="收起侧栏" onClick={onCollapse}>
          <PanelLeftClose size={15} />
        </IconButton>
        <Link
          to={{ pathname: "/canvas", hash: "templates" }}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-sm text-fg-muted transition-colors duration-instant hover:bg-surface-2/60 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500/40"
        >
          <LayoutTemplate size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />
          模版库
        </Link>
      </div>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <span className="text-2xs font-semibold uppercase tracking-[0.14em] text-fg-subtle">我的画布</span>
        <IconButton ref={createButton} size="sm" label="新建画布" onClick={() => setCreating(true)}>
          <Plus size={14} />
        </IconButton>
      </div>
      <div className="shrink-0 p-4">
        <SearchInput
          aria-label="搜索画布名称"
          maxLength={CANVAS_TITLE_MAX}
          placeholder="搜索画布名称"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <nav ref={scroller} aria-label="画布列表" className="forge-scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {list.isPending ? (
          <div className="space-y-1.5 px-1">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-8 rounded-md" />
            ))}
          </div>
        ) : list.isLoadingError ? (
          // 只在一张都没拉到时换成失败说明；已有列表时后台重拉失败，保留原列表
          <div className="px-2 py-6 text-center">
            <p className="text-xs text-fg-muted">画布列表没加载出来</p>
            <Button size="sm" variant="ghost" className="mt-2" iconLeft={<RotateCcw size={13} />} onClick={() => void list.refetch()}>
              重试
            </Button>
          </div>
        ) : items.length === 0 ? (
          q ? (
            <div className="px-2 py-6 text-center">
              <p className="text-xs text-fg-muted">没有匹配的画布</p>
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => setQuery("")}>
                清空关键词
              </Button>
            </div>
          ) : (
            <p className="px-3 py-6 text-center text-xs leading-relaxed text-fg-subtle">
              <span className="block">还没有画布</span>
              <span className="block">点右上角「+」新建一张</span>
            </p>
          )
        ) : (
          <div className="space-y-0.5">
            {items.map((item) => (
              <SidebarRow key={item.id} item={item} onRequestDelete={requestDelete} registerLink={registerLink} />
            ))}
          </div>
        )}
        {list.isFetchNextPageError && (
          <div className="px-2 pt-2 text-center">
            <Button
              size="sm"
              variant="ghost"
              iconLeft={<RotateCcw size={13} />}
              onClick={() => void list.fetchNextPage()}
            >
              没加载完，重试
            </Button>
          </div>
        )}
        <div ref={sentinel} aria-hidden />
      </nav>
      <CreateCanvasDialog open={creating} onOpenChange={setCreating} />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) remove.reset();
        }}
        onCloseAutoFocus={placeFocusAfterDelete}
        title={`确定删除「${deleteTarget?.title ?? ""}」吗？`}
        description="画布删除后无法恢复；画布里已经生成的作品仍保留在「我的作品」里。"
        confirmLabel="删除画布"
        isPending={remove.isPending}
        errorMessage={remove.isError ? userMessage(remove.error, "没有删除成功，请稍后再试") : undefined}
        onConfirm={confirmDelete}
      />
    </aside>
  );
}
