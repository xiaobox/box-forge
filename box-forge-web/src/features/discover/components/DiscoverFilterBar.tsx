import { useRef, useState } from "react";
import { KindSegmented } from "./KindSegmented";
import { SearchBar } from "./SearchBar";
import type { SearchSuggestion, SearchToken } from "./SearchBar";
import { GuidedChipsRow } from "./GuidedChipsRow";
import { FilterPanel } from "./FilterPanel";
import type { TagGroup } from "./FilterPanel";
import type { FacetDropdownProps } from "./FacetDropdown";
import type { DiscoverKind } from "../hooks/useDiscoverFilters";

interface Props {
  // ── SearchBar（一体化搜索条：token 化的已选条件 + 联想 + 计数 + 筛选入口） ──
  tokens: SearchToken[];
  draft: string;
  onDraftChange: (v: string) => void;
  onSubmitQuery: (q: string) => void;
  onPickTagSuggestion: (tag: string, axis: string) => void;
  onRemoveLastToken: () => void;
  onClearAll: () => void;
  suggestions: SearchSuggestion[];
  /** 联想 listbox 的开合——数据来源（关键词 API + 本地词表匹配）在页面，异步到达后
   *  也可能要强开,所以由页面持有这份状态,本组件只透传。 */
  suggestionsOpen: boolean;
  onSuggestionsOpenChange: (open: boolean) => void;
  total?: number | null;

  // ── GuidedChipsRow（顺藤摸瓜：当前结果的高频关键词/标签 + 段控） ──
  guidedKeywords: { keyword: string; count: number | null }[];
  guidedTags: { tag: string; axis: string; count: number | null }[];
  onPickKeyword: (kw: string) => void;
  onPickTag: (tag: string, axis: string) => void;
  kind: DiscoverKind;
  onKindChange: (k: DiscoverKind) => void;

  // ── FilterPanel（三组受控词表 chip + 模型/团队/项目下拉） ──
  tagGroups: TagGroup[];
  selectedTags: ReadonlySet<string>;
  onToggleTag: (tag: string, axis: string) => void;
  modelFacet: FacetDropdownProps;
  teamFacet: FacetDropdownProps;
  projectFacet: FacetDropdownProps;
  /** 已生效的非搜索词筛选个数(标签+模型+团队/二级团队+项目)——同时喂给 SearchBar
   *  的「筛选 · N」按钮与 FilterPanel 底部「已选 N 个条件」,两处口径必须一致。 */
  filterCount: number;
}

/**
 * 发现页筛选条（样稿方案 A）—— 组合层：一体化搜索条 + 顺藤摸瓜推荐行 + 筛选面板。
 * 不持有任何筛选数据与请求，只持有「筛选面板开合」这一份纯 UI 状态——数据/状态
 * 全部经 props 由 DiscoverPage 装配（状态层 useDiscoverFilters、联想/顺藤摸瓜数据
 * 源都在页面）。取代 2026-09-02 前的 DiscoverSearchBox + 六个 FacetDropdown +
 * AppliedFiltersBar 薄组合层。
 */
export function DiscoverFilterBar({
  tokens,
  draft,
  onDraftChange,
  onSubmitQuery,
  onPickTagSuggestion,
  onRemoveLastToken,
  onClearAll,
  suggestions,
  suggestionsOpen,
  onSuggestionsOpenChange,
  total,
  guidedKeywords,
  guidedTags,
  onPickKeyword,
  onPickTag,
  kind,
  onKindChange,
  tagGroups,
  selectedTags,
  onToggleTag,
  modelFacet,
  teamFacet,
  projectFacet,
  filterCount,
}: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  return (
    <div
      className={
        // sticky 在 AppShell header(h-16) 下方:滚动后 filter 留在视口顶部,不用回顶就能切筛选。
        "sticky top-16 z-20 gallery-glass backdrop-blur-md " +
        "shadow-[inset_0_-1px_0_0_rgb(var(--ember-500-rgb)/0.07)]"
      }
    >
      <div className="mx-auto flex max-w-[2160px] flex-col gap-2.5 px-4 py-3.5 sm:px-8 xl:px-12">
        <div ref={anchorRef}>
          <SearchBar
            tokens={tokens}
            draft={draft}
            onDraftChange={onDraftChange}
            onSubmitQuery={onSubmitQuery}
            onPickTagSuggestion={onPickTagSuggestion}
            onRemoveLastToken={onRemoveLastToken}
            onClearAll={onClearAll}
            suggestions={suggestions}
            suggestionsOpen={suggestionsOpen}
            onSuggestionsOpenChange={onSuggestionsOpenChange}
            total={total}
            filterCount={filterCount}
            onOpenFilters={() => setFiltersOpen((open) => !open)}
            filtersOpen={filtersOpen}
          />
        </div>

        <GuidedChipsRow
          keywords={guidedKeywords}
          tags={guidedTags}
          onPickKeyword={onPickKeyword}
          onPickTag={onPickTag}
          rightSlot={<KindSegmented kind={kind} onChange={onKindChange} />}
        />
      </div>

      <FilterPanel
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        anchorRef={anchorRef}
        tagGroups={tagGroups}
        selectedTags={selectedTags}
        onToggleTag={onToggleTag}
        modelFacet={modelFacet}
        teamFacet={teamFacet}
        projectFacet={projectFacet}
        total={total}
        appliedCount={filterCount}
        onClearAll={onClearAll}
      />
    </div>
  );
}
