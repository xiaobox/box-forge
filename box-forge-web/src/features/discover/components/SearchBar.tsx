import { Search, X } from "lucide-react";
import { useId } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import { cx } from "../../../shared/components/forge/utils";

export type SearchTokenKind = "q" | "tag" | "model" | "team" | "secondary_team" | "project";

export interface SearchToken {
  key: string;
  kind: SearchTokenKind;
  label: string;
  onRemove: () => void;
}

export interface SearchSuggestion {
  kind: "keyword" | "tag";
  value: string;
  axis?: string;
  count?: number;
}

export interface SearchBarProps {
  tokens: SearchToken[];
  draft: string;
  onDraftChange: (v: string) => void;
  /** Enter（trim 后非空）/ 选关键词联想。 */
  onSubmitQuery: (q: string) => void;
  onPickTagSuggestion: (tag: string, axis: string) => void;
  /** 空输入时 Backspace。 */
  onRemoveLastToken: () => void;
  onClearAll: () => void;
  suggestions: SearchSuggestion[];
  suggestionsOpen: boolean;
  onSuggestionsOpenChange: (open: boolean) => void;
  /** undefined → 「计算中…」；null → 不显示；number → 「共 N 件」。 */
  total?: number | null;
  filterCount: number;
  onOpenFilters: () => void;
  filtersOpen: boolean;
}

const TOKEN_PREFIX: Partial<Record<SearchTokenKind, string>> = {
  model: "模型",
  team: "团队",
  secondary_team: "团队",
  project: "项目",
};

function tokenDisplayText(token: SearchToken): string {
  const prefix = TOKEN_PREFIX[token.kind];
  return prefix ? `${prefix} · ${token.label}` : token.label;
}

function formatTotal(total: number | null | undefined): string | null {
  if (total === undefined) return "计算中…";
  if (total === null) return null;
  return `共 ${total.toLocaleString("zh-CN")} 件`;
}

/**
 * 发现页一体化搜索条（样稿方案 A）：token 化的已选条件住在搜索框里，
 * Enter 把当前输入落成搜索词 token，联想 listbox 完全受 suggestionsOpen 控制。
 *
 * DOM 顺序刻意把 `<input>` 排在 token 列表之前（配合 `order-*` 把视觉顺序转回
 * 「token · 输入」）——键盘 Tab 序按 §5.2 要求走「输入 → token × → 筛选 → 清除」，
 * 而 Tab 序跟 DOM 顺序走、不受 CSS order 影响。
 */
export function SearchBar({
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
  filterCount,
  onOpenFilters,
  filtersOpen,
}: SearchBarProps) {
  const listboxId = useId();
  const totalLabel = formatTotal(total);
  const showListbox = suggestionsOpen && suggestions.length > 0;

  function commitDraft() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSubmitQuery(trimmed);
    onSuggestionsOpenChange(false);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value;
    onDraftChange(next);
    if (suggestions.length > 0) {
      onSuggestionsOpenChange(true);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      commitDraft();
    } else if (event.key === "Escape") {
      onSuggestionsOpenChange(false);
    } else if (event.key === "Backspace" && draft.length === 0 && tokens.length > 0) {
      onRemoveLastToken();
    }
  }

  function handleSelectSuggestion(suggestion: SearchSuggestion) {
    if (suggestion.kind === "keyword") {
      onSubmitQuery(suggestion.value);
    } else {
      onPickTagSuggestion(suggestion.value, suggestion.axis ?? "");
    }
    onSuggestionsOpenChange(false);
  }

  function handleClearAll() {
    onClearAll();
    onSuggestionsOpenChange(false);
  }

  return (
    <div className="relative w-full">
      <div
        data-testid="discover-search-bar"
        className={cx(
          "flex min-h-[46px] w-full flex-wrap items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5",
          "transition-colors duration-instant focus-within:border-ember-500 focus-within:ring-2 focus-within:ring-ember-500/20",
        )}
      >
        <Search
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className="order-1 shrink-0 text-fg-subtle"
        />

        <input
          type="text"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={suggestionsOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={draft}
          placeholder={tokens.length > 0 ? "再加个词，或从右边挑条件" : "搜索作品，或从右边挑条件"}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          className="order-3 min-w-[96px] flex-1 bg-transparent text-sm text-fg outline-none placeholder:italic placeholder:text-fg-subtle"
        />

        {tokens.map((token) => (
          <span
            key={token.key}
            data-testid="search-token"
            className={cx(
              "order-2 inline-flex h-[26px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm py-0 pl-2.5 pr-1.5 text-sm font-medium",
              token.kind === "q" ? "bg-ember-500/15 text-ember-text" : "bg-surface-2 text-fg",
            )}
          >
            <span className="truncate">{tokenDisplayText(token)}</span>
            <button
              type="button"
              aria-label={`移除 ${token.label}`}
              onClick={token.onRemove}
              className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full opacity-75 transition-opacity duration-instant hover:opacity-100"
            >
              <X size={11} strokeWidth={2.5} />
            </button>
          </span>
        ))}

        {totalLabel !== null && (
          <span className="order-4 shrink-0 whitespace-nowrap font-mono text-2xs tabular-nums text-fg-subtle">
            {totalLabel}
          </span>
        )}

        <button
          type="button"
          data-testid="open-filters"
          aria-haspopup="dialog"
          aria-expanded={filtersOpen}
          onClick={onOpenFilters}
          className="order-5 shrink-0 whitespace-nowrap rounded-sm bg-surface-2 px-3 py-1 text-xs font-medium text-fg transition-colors duration-instant hover:bg-surface-3"
        >
          筛选{filterCount > 0 ? ` · ${filterCount}` : ""}
        </button>

        {tokens.length > 0 && (
          <button
            type="button"
            aria-label="清除全部条件"
            onClick={handleClearAll}
            className="order-6 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-fg-subtle transition-colors duration-instant hover:bg-surface-3 hover:text-fg"
          >
            <X size={13} strokeWidth={1.75} />
          </button>
        )}
      </div>

      {showListbox && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="搜索联想"
          className={cx(
            "absolute left-0 right-0 top-full z-50 mt-1.5 max-h-72 overflow-y-auto rounded-lg border border-border/80 bg-surface p-1.5 shadow-elev-3",
            "animate-in fade-in-0 zoom-in-95",
          )}
        >
          {suggestions.map((suggestion) => (
            <button
              key={`${suggestion.kind}:${suggestion.value}:${suggestion.axis ?? ""}`}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => handleSelectSuggestion(suggestion)}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-fg transition-colors duration-instant hover:bg-surface-2"
            >
              {suggestion.kind === "keyword" ? (
                <>
                  <span className="min-w-0 flex-1 truncate">{suggestion.value}</span>
                  {typeof suggestion.count === "number" && (
                    <span className="shrink-0 text-2xs tabular-nums text-fg-subtle">
                      {suggestion.count}
                    </span>
                  )}
                </>
              ) : (
                <span className="min-w-0 flex-1 truncate">标签 · {suggestion.value}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
