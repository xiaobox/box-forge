import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "../../../shared/components/forge/Input";
import { ToggleGroup } from "../../../shared/components/forge/ToggleGroup";

type Mode = "pinyin" | "replace";

interface Row {
  id: string;
  word: string;
  mode: Mode;
  value: string;
}

const MAX_ROWS = 8;
let rowSeq = 0;
function nextRowId(): string {
  rowSeq += 1;
  return `pron-row-${rowSeq}`;
}

function parseEntry(entry: string): Row {
  const slashIdx = entry.indexOf("/");
  const word = slashIdx >= 0 ? entry.slice(0, slashIdx) : entry;
  const rest = slashIdx >= 0 ? entry.slice(slashIdx + 1) : "";
  const mode: Mode = rest.startsWith("(") ? "pinyin" : "replace";
  return { id: nextRowId(), word, mode, value: rest };
}

function serialize(rows: Row[]): string[] {
  return rows
    .filter((r) => r.word.trim() && r.value.trim())
    .map((r) => `${r.word.trim()}/${r.value.trim()}`);
}

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
}

/**
 * 多音字纠正行编辑器：词 + 模式（拼音声调 / 整词替换）+ 值。产出
 * `["词/(pin1)(yin1)", "词/替换词"]`（`pronunciation_tones` 契约）。
 *
 * 内部维护一份带稳定 id 的行状态而非直接派生自 `value`，否则每次输入都会
 * 重新解析出新 id，导致行 remount 丢焦点。只有当外部 `value`（模型切换 /
 * 复用回填）真的偏离了上次自己 emit 的内容时才重新从 prop 播种。
 */
export function PronunciationDictEditor({ value, onChange }: Props) {
  const [rows, setRows] = useState<Row[]>(() => value.map(parseEntry));
  const lastEmittedRef = useRef<string[]>(value);

  useEffect(() => {
    if (JSON.stringify(value) === JSON.stringify(lastEmittedRef.current)) return;
    setRows(value.map(parseEntry));
    lastEmittedRef.current = value;
  }, [value]);

  function emit(next: Row[]) {
    setRows(next);
    const serialized = serialize(next);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  }

  function addRow() {
    if (rows.length >= MAX_ROWS) return;
    emit([...rows, { id: nextRowId(), word: "", mode: "pinyin", value: "" }]);
  }

  function removeRow(id: string) {
    emit(rows.filter((r) => r.id !== id));
  }

  function updateRow(id: string, patch: Partial<Row>) {
    emit(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  return (
    <div className="flex flex-col gap-2.5">
      {rows.length === 0 && (
        <p className="text-2xs text-fg-subtle">
          纠正多音字读音，或把某个词整体替换成另一种朗读方式。
        </p>
      )}
      {rows.map((row) => (
        <div
          key={row.id}
          className="flex flex-col gap-2.5 rounded-md border border-border/50 bg-surface-2/30 p-2.5"
        >
          <div className="flex items-center gap-2">
            <Input
              compact
              value={row.word}
              onChange={(e) => updateRow(row.id, { word: e.target.value })}
              placeholder="词语"
              className="min-w-0 flex-1"
            />
            <ToggleGroup
              value={row.mode}
              onValueChange={(mode) => updateRow(row.id, { mode })}
              options={[
                { value: "pinyin", label: "拼音声调" },
                { value: "replace", label: "整词替换" },
              ]}
              ariaLabel="纠正模式"
              className="shrink-0"
            />
            <button
              type="button"
              aria-label="删除这一行"
              onClick={() => removeRow(row.id)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors duration-instant hover:bg-error/10 hover:text-error"
            >
              <Trash2 size={14} strokeWidth={1.75} />
            </button>
          </div>
          <Input
            compact
            value={row.value}
            onChange={(e) => updateRow(row.id, { value: e.target.value })}
            placeholder={row.mode === "pinyin" ? "如 (chu3)(li3)，逐字标声调" : "替换后朗读的词"}
          />
        </div>
      ))}
      {rows.length < MAX_ROWS && (
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1.5 self-start rounded-full border border-dashed border-border/60 px-3 py-1.5 text-2xs text-fg-muted transition-colors duration-instant hover:border-ember-500/40 hover:bg-ember-500/[0.08] hover:text-ember-text"
        >
          <Plus size={11} strokeWidth={2} />
          添加一行
        </button>
      )}
    </div>
  );
}
