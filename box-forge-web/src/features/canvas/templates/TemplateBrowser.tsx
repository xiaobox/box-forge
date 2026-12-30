import { LayoutTemplate, RotateCcw } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, EmptyState, SearchInput, Skeleton, ToggleGroup, type ToggleOption } from "../../../shared/components/forge";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { CANVAS_TITLE_MAX } from "../lib/nodeNames";
import type { CanvasTemplateListItem } from "../types";
import type { TemplateScope } from "./api";
import { TemplateCard } from "./TemplateCard";
import { useTemplateList } from "./useTemplates";

const SEARCH_DEBOUNCE_MS = 250;
const SCOPES: Array<ToggleOption<TemplateScope>> = [
  { value: "all", label: "全部模版" },
  { value: "mine", label: "我的模版" },
];
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(theme(spacing.60),1fr))] gap-4";
const EMPTY_HINT = "在画布顶部点「保存为模版」，把流程分享给大家。";

interface Props {
  /** 标题行左侧（首页是「模版库」小标题；应用模版的选择器里由弹窗标题说明，不给）。 */
  heading?: ReactNode;
  /** 滚动容器：滚到底自动加载下一页。不给就按浏览器视口算。 */
  scrollRoot?: RefObject<HTMLElement | null>;
  onOpen: (item: CanvasTemplateListItem) => void;
  /** 卡片「⋯」（任务 26）；返回 null 的卡片不放。 */
  menuFor?: (item: CanvasTemplateListItem) => ReactNode;
}

/**
 * 模版库（spec §8.1）：段控「全部模版 / 我的模版」+ 名称搜索 + 卡片网格（同「最近画布」列宽），滚到底自动加载下一页（每页 24）。
 * 失败与没有结果分开显示：失败给重试；搜不到给清空关键词；本来就没有的说怎么发布。
 */
export function TemplateBrowser({ heading, scrollRoot, onOpen, menuFor }: Props) {
  const [scope, setScope] = useState<TemplateScope>("all");
  const [query, setQuery] = useState("");
  const q = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const list = useTemplateList(scope, q);
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const sentinel = useRef<HTMLDivElement>(null);
  // 下一页没拉到时停下自动加载，改由底部「重试」手动继续（同侧栏画布列表）
  useInfiniteScroll(
    sentinel,
    () => void list.fetchNextPage(),
    !!list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError,
    scrollRoot,
  );

  let body: ReactNode;
  if (list.isPending) {
    body = (
      <div className={GRID}>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="aspect-[16/12] rounded-lg" />
        ))}
      </div>
    );
  } else if (list.isLoadingError) {
    body = (
      <div className="flex items-center gap-3 text-sm text-fg-muted">
        模版库没加载出来
        <Button size="sm" variant="ghost" iconLeft={<RotateCcw size={13} />} onClick={() => void list.refetch()}>
          重试
        </Button>
      </div>
    );
  } else if (items.length === 0) {
    body = q ? (
      <div className="flex items-center gap-3 text-sm text-fg-muted">
        没有匹配的模版
        <Button size="sm" variant="ghost" onClick={() => setQuery("")}>
          清空关键词
        </Button>
      </div>
    ) : (
      <EmptyState
        icon={<LayoutTemplate size={24} strokeWidth={1.75} />}
        title={scope === "mine" ? "你还没有发布过模版" : "模版库还是空的"}
        description={EMPTY_HINT}
      />
    );
  } else {
    body = (
      <div className={GRID}>
        {items.map((item) => (
          <TemplateCard key={item.id} item={item} onOpen={onOpen} menu={menuFor?.(item)} />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading ?? <span />}
        <div className="flex flex-wrap items-center gap-3">
          <ToggleGroup ariaLabel="模版范围" value={scope} onValueChange={setScope} options={SCOPES} />
          <div className="w-56">
            <SearchInput
              aria-label="搜索模版名称"
              placeholder="搜索模版名称"
              maxLength={CANVAS_TITLE_MAX}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
      </div>
      {body}
      {list.isFetchNextPageError && (
        <div className="text-center">
          <Button size="sm" variant="ghost" iconLeft={<RotateCcw size={13} />} onClick={() => void list.fetchNextPage()}>
            没加载完，重试
          </Button>
        </div>
      )}
      <div ref={sentinel} aria-hidden />
    </div>
  );
}
