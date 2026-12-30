import { Check, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  /** 已有标签池（去重），来自风格库已保存的模板标签 */
  suggestions: string[];
}

const MAX_TAGS = 8;
const MAX_LEN = 20;

const selectedChip =
  "border-ember-500/40 bg-ember-500/15 text-ember-text";

export function TagPicker({ value, onChange, suggestions }: Props) {
  const [query, setQuery] = useState("");
  const atLimit = value.length >= MAX_TAGS;

  const add = (raw: string) => {
    const tag = raw.trim();
    if (!tag || value.includes(tag) || atLimit || tag.length > MAX_LEN) return;
    onChange([...value, tag]);
    setQuery("");
  };

  const remove = (tag: string) => onChange(value.filter((x) => x !== tag));

  const toggle = (tag: string) => {
    if (value.includes(tag)) remove(tag);
    else add(tag);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add(query);
    }
  };

  // 已选标签即便不在 suggestions 里也作为高亮选项出现，方便在标签云里直接取消
  const options = Array.from(new Set([...value, ...suggestions]));

  return (
    <div className="flex flex-col gap-2">
      {/* 已选 chip + 输入框常驻一行 */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-transparent bg-surface-2 px-2 py-1.5 transition-colors duration-instant focus-within:border-ember-500/40">
        {value.map((tag) => (
          <span
            key={tag}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium ${selectedChip}`}
          >
            {tag}
            <button
              type="button"
              aria-label={`移除 ${tag}`}
              onClick={() => remove(tag)}
              className="text-ember-text/70 transition-colors duration-instant hover:text-ember-text"
            >
              <X size={11} strokeWidth={2} />
            </button>
          </span>
        ))}
        <input
          aria-label="新增标签"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder={atLimit ? "已达上限" : value.length ? "继续输入…" : "输入后回车新增"}
          disabled={atLimit}
          className="h-6 min-w-[6rem] flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed"
        />
      </div>

      {/* 常用标签云：常驻可见，点击多选 */}
      {options.length > 0 && (
        <div>
          <p className="mb-1.5 text-2xs text-fg-subtle">常用标签（点击多选）</p>
          <div
            role="listbox"
            aria-label="常用标签"
            aria-multiselectable
            className="flex max-h-[120px] flex-wrap gap-1.5 overflow-auto"
          >
            {options.map((tag) => {
              const selected = value.includes(tag);
              const disabled = !selected && atLimit;
              return (
                <button
                  key={tag}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={disabled}
                  onClick={() => toggle(tag)}
                  className={
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors duration-instant " +
                    (selected
                      ? selectedChip
                      : "border-transparent bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40")
                  }
                >
                  {selected && <Check size={11} strokeWidth={2.5} />}
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
