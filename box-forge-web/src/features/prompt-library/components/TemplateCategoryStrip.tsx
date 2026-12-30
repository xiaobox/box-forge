import { ALL_TAG } from "../lib/templateFilters";

interface Props {
  tags: string[];
  /** 当前选中的标签集（空 = 全部） */
  activeTags: string[];
  onToggle: (tag: string) => void;
  onClear: () => void;
}

const chip =
  "rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-instant";
const on = "border-ember-500/40 bg-ember-500/15 text-ember-text";
const off = "border-transparent bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg";

export function TemplateCategoryStrip({ tags, activeTags, onToggle, onClear }: Props) {
  const allActive = activeTags.length === 0;
  return (
    <div className="flex flex-wrap gap-1.5">
      <button
        type="button"
        aria-pressed={allActive}
        onClick={onClear}
        className={`${chip} ${allActive ? on : off}`}
      >
        {ALL_TAG}
      </button>
      {tags.map((tag) => {
        const active = activeTags.includes(tag);
        return (
          <button
            key={tag}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(tag)}
            className={`${chip} ${active ? on : off}`}
          >
            {tag}
          </button>
        );
      })}
    </div>
  );
}
