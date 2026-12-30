import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { SearchInput } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";

export interface FacetOption {
  id: string;
  label: string;
  count?: number;
  colorHex?: string | null;
  /** 标签前的图标（模型品牌 / 项目图标）；给了 icon 就不再画 colorHex 色点。 */
  icon?: ReactNode;
  /** 仅 single 模式有意义（团队一级/二级）。multi 轴不带 children。 */
  children?: FacetOption[];
}

export interface FacetDropdownProps {
  /** 「风格」——trigger 文案与搜索占位共用。 */
  label: string;
  options: FacetOption[];
  selected: ReadonlySet<string>;
  /** multi：普通多选（标签/模型）。single：互斥单选（团队，含二级 single）。 */
  mode: "multi" | "single";
  onToggle: (id: string, parentId?: string) => void;
  onClear: () => void;
  /** options.length > 12 时调用方传 true，弹层顶部加搜索框。 */
  searchable?: boolean;
  /** 达 maxSelected 上限时，未选中项 disabled 的 title 提示文案。 */
  disabledReason?: string;
  maxSelected?: number;
  /** facet-purpose / facet-style / facet-tone / facet-model / facet-team / facet-project */
  testId: string;
}

function filterOptions(options: FacetOption[], query: string): FacetOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return options;
  const result: FacetOption[] = [];
  for (const option of options) {
    const selfMatch = option.label.toLowerCase().includes(needle);
    const children = option.children ? filterOptions(option.children, query) : undefined;
    if (selfMatch) {
      result.push(option);
    } else if (children && children.length > 0) {
      result.push({ ...option, children });
    }
  }
  return result;
}

/** 已选中的子项对应的父级自动展开——只在真有新增时才返回新引用（防空更新触发无限渲染）。 */
function withAutoExpanded(
  options: FacetOption[],
  selected: ReadonlySet<string>,
  current: ReadonlySet<string>,
): ReadonlySet<string> {
  let next: Set<string> | null = null;
  for (const option of options) {
    if (option.children?.some((child) => selected.has(child.id)) && !current.has(option.id)) {
      if (!next) next = new Set(current);
      next.add(option.id);
    }
  }
  return next ?? current;
}

function ColorDot({ colorHex }: { colorHex: string | null | undefined }) {
  if (!colorHex) return null;
  return (
    <span
      aria-hidden
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: colorHex }}
    />
  );
}

export function FacetDropdown({
  label,
  options,
  selected,
  mode,
  onToggle,
  onClear,
  searchable = false,
  disabledReason,
  maxSelected,
  testId,
}: FacetDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() =>
    withAutoExpanded(options, selected, new Set()),
  );

  // options/selected 变化时（外部状态如 URL/reuse 回填）让选中子项的父级自动展开——
  // React 官方「渲染期间调整 state」范式，避免 effect 里 setState 的级联渲染
  // （react-hooks/set-state-in-effect，同 PolicyTree.tsx / GenerationFeed.tsx 先例）。
  const [prevOptions, setPrevOptions] = useState(options);
  const [prevSelected, setPrevSelected] = useState(selected);
  if (prevOptions !== options || prevSelected !== selected) {
    setPrevOptions(options);
    setPrevSelected(selected);
    const next = withAutoExpanded(options, selected, expandedIds);
    if (next !== expandedIds) setExpandedIds(next);
  }

  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const atLimit = typeof maxSelected === "number" && selected.size >= maxSelected;
  const role: "radio" | "checkbox" = mode === "single" ? "radio" : "checkbox";
  const selectedCount = selected.size;

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSelectOption(id: string, parentId: string | undefined, hasChildren: boolean) {
    onToggle(id, parentId);
    if (hasChildren) {
      setExpandedIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    }
  }

  function renderOption(option: FacetOption, parentId?: string) {
    const isSelected = selected.has(option.id);
    const disabled = !isSelected && atLimit;
    const hasChildren = !!option.children && option.children.length > 0;
    const isExpanded = expandedIds.has(option.id);

    return (
      <div key={option.id}>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            role={role}
            aria-checked={isSelected}
            disabled={disabled}
            title={disabled ? disabledReason : undefined}
            onClick={() => handleSelectOption(option.id, parentId, hasChildren)}
            className={cx(
              "flex flex-1 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-instant",
              isSelected ? "bg-ember-500/15 text-ember-text" : "text-fg hover:bg-surface-2",
              disabled && "cursor-not-allowed opacity-40 hover:bg-transparent",
            )}
          >
            <span
              aria-hidden
              className={cx(
                "flex h-4 w-4 shrink-0 items-center justify-center border",
                role === "radio" ? "rounded-full" : "rounded",
                isSelected
                  ? "border-ember-500 bg-ember-500"
                  : "border-border-strong bg-surface-2",
              )}
            >
              {isSelected && role === "checkbox" && (
                <Check size={11} strokeWidth={3} className="text-fg-on-ember" />
              )}
              {isSelected && role === "radio" && (
                <span className="h-1.5 w-1.5 rounded-full bg-fg-on-ember" />
              )}
            </span>
            {option.icon ? (
              <span aria-hidden className="flex shrink-0 items-center">
                {option.icon}
              </span>
            ) : (
              <ColorDot colorHex={option.colorHex} />
            )}
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {typeof option.count === "number" && (
              <span className="shrink-0 text-2xs tabular-nums text-fg-subtle">
                {option.count}
              </span>
            )}
          </button>
          {hasChildren && (
            <button
              type="button"
              aria-label={isExpanded ? `收起 ${option.label}` : `展开 ${option.label}`}
              onClick={() => toggleExpanded(option.id)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors duration-instant hover:bg-surface-2 hover:text-fg"
            >
              <ChevronRight
                size={14}
                strokeWidth={1.75}
                className={cx("transition-transform duration-short", isExpanded && "rotate-90")}
              />
            </button>
          )}
        </div>
        {hasChildren && isExpanded && (
          <div className="ml-5 mt-0.5 space-y-0.5 border-l border-border/60 pl-2">
            {option.children!.map((child) => renderOption(child, option.id))}
          </div>
        )}
      </div>
    );
  }

  return (
    // modal={false}：默认的 modal popover 会锁滚动并把弹层外内容整体 aria-hidden——
    // 六个分面并排,逐个开关切换筛选是这页的主操作,不需要这层隔离,滚动锁死会很烦人。
    <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid={testId}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={cx(
            "heated-edge inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors duration-instant",
            selectedCount > 0
              ? "border-ember-500/50 bg-ember-500/15 text-ember-text"
              : "border-border-strong/60 bg-surface-2/70 text-fg-muted hover:bg-surface-3 hover:text-fg",
          )}
        >
          <span>{selectedCount > 0 ? `${label} · ${selectedCount}` : label}</span>
          <ChevronDown size={13} strokeWidth={1.75} className="shrink-0" />
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={8}
          className={cx(
            "z-50 flex max-h-96 w-64 flex-col overflow-hidden rounded-lg border border-border/80 bg-surface p-1.5 shadow-elev-3",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
            "data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1",
          )}
        >
          {searchable && (
            <div className="p-1 pb-2">
              <SearchInput
                aria-label={`搜索${label}`}
                placeholder={`搜索${label}…`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}

          <div className="flex-1 space-y-0.5 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="py-6 text-center text-xs text-fg-subtle">没有匹配项</p>
            ) : (
              filtered.map((option) => renderOption(option))
            )}
          </div>

          <div className="mt-1 flex items-center justify-between border-t border-border pt-2">
            <span className="text-2xs text-fg-subtle">
              已选 {selectedCount}
              {typeof maxSelected === "number" ? `/${maxSelected}` : ""}
            </span>
            <button
              type="button"
              onClick={onClear}
              disabled={selectedCount === 0}
              className="text-2xs font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline disabled:cursor-not-allowed disabled:opacity-40"
            >
              清空
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
