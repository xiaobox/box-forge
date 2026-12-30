import { Plus, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { Button, IconButton, Input } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import {
  addOption,
  DROPDOWN_MAX_OPTIONS,
  DROPDOWN_OPTION_MAX,
  dropdownOps,
  OPTION_PROBLEM_TEXT,
  removeOption,
  renameOption,
  selectOption,
  type OptionProblem,
} from "../lib/dropdown";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { DropdownData } from "../types";
import { DraftField } from "./DraftField";

/** 选项行：平时是一行字（不像一排表单框），悬停 / 聚焦才出底色与描边，点了就能改。 */
const OPTION_FIELD_CLASS =
  "h-8 w-full min-w-0 truncate rounded-md border border-transparent bg-transparent px-2 text-sm text-fg outline-none transition-[background-color,border-color,box-shadow] duration-instant hover:bg-surface-2 focus:border-ember-500/60 focus:bg-surface-2 focus:ring-2 focus:ring-ember-500/20 disabled:cursor-default disabled:hover:bg-transparent";

/**
 * Dropdown 选项编辑（spec §6.2 / PRD §6.5）：选项非空、不重复、≤200 字、≤50 个，不合格当场说明；
 * 删掉选中项同时清空选中（同一次写入），并在选项列表上方提醒重选。左侧圆点选运行时用哪一个（与卡片上的下拉是同一个值）。
 */
export function DropdownInspector({ nodeId, data, readonly }: { nodeId: string; data: DropdownData; readonly: boolean }) {
  const store = useCanvasDocStore();
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<OptionProblem | null>(null);
  // 刚在这里删掉的选中项（A-10）：重新选中任意一项、或撤销把它恢复后，提醒自然消失；删光了选项时不提醒（没得选）
  const [removedSelected, setRemovedSelected] = useState<string | null>(null);
  const askReselect =
    removedSelected !== null &&
    data.selected === null &&
    data.options.length > 0 &&
    !data.options.includes(removedSelected);
  const full = data.options.length >= DROPDOWN_MAX_OPTIONS;
  // 属性级写入：只写变了的 options / selected，与卡片上「只改 selected」一致，多页签不互相覆盖
  const write = (next: DropdownData, label: string) => {
    const ops = dropdownOps(nodeId, data, next);
    if (ops.length > 0) store.getState().commit(ops, { label });
  };

  const add = () => {
    const result = addOption(data, draft);
    if ("problem" in result) {
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setDraft("");
    write(result.data, "添加选项");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // 输入法确认候选的回车（Safari 上 keyCode 为 229）不加选项
    if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      add();
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs font-medium text-fg-subtle">
        <span>选项</span>
        <span className="tabular text-2xs">
          {data.options.length}/{DROPDOWN_MAX_OPTIONS}
        </span>
      </div>
      {askReselect && (
        <p role="status" className="text-2xs leading-relaxed text-warning">
          刚才选中的选项已删除，请重新选一个
        </p>
      )}
      {data.options.length === 0 ? (
        <p className="text-xs leading-relaxed text-fg-subtle">
          {readonly ? "还没有选项。" : "还没有选项。加几个，运行时用选中的那一个。"}
        </p>
      ) : (
        <ul role="radiogroup" aria-label="运行时用哪个选项" className="space-y-1">
          {data.options.map((option, index) => {
            const checked = data.selected === option;
            return (
              <li key={option} className="group/option flex items-center gap-2">
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-label={option}
                  disabled={readonly}
                  onClick={() => {
                    if (!checked) write(selectOption(data, option), "选择选项");
                  }}
                  className={cx(
                    "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-instant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-not-allowed",
                    checked ? "border-ember-500 bg-ember-500" : "border-fg-subtle/70 hover:border-fg-muted",
                  )}
                >
                  {checked && <span className="h-1.5 w-1.5 rounded-full bg-fg-on-ember" />}
                </button>
                <div className="min-w-0 flex-1">
                  <DraftField
                    bare
                    aria-label={`选项 ${index + 1}`}
                    title={option}
                    value={option}
                    disabled={readonly}
                    onCommit={(raw) => {
                      const result = renameOption(data, index, raw);
                      if ("problem" in result) {
                        setProblem(result.problem);
                        return false;
                      }
                      setProblem(null);
                      write(result.data, "修改选项");
                    }}
                    onDiscard={() => setProblem(null)}
                    className={OPTION_FIELD_CLASS}
                  />
                </div>
                {!readonly && (
                  <IconButton
                    size="sm"
                    variant="danger"
                    label={`删除选项「${option}」`}
                    onClick={() => {
                      if (checked) setRemovedSelected(option);
                      write(removeOption(data, option), "删除选项");
                    }}
                    className="opacity-60 group-hover/option:opacity-100 focus-visible:opacity-100"
                  >
                    <X size={13} />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!readonly && (
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Input
              compact
              aria-label="新选项"
              placeholder={full ? `最多 ${DROPDOWN_MAX_OPTIONS} 个选项` : "输入一个选项，回车添加"}
              value={draft}
              maxLength={DROPDOWN_OPTION_MAX}
              disabled={full}
              onChange={(event) => {
                setDraft(event.target.value);
                if (problem) setProblem(null);
              }}
              onKeyDown={onKeyDown}
              className="h-8"
            />
          </div>
          <Button
            size="sm"
            variant="anvil"
            iconLeft={<Plus size={14} />}
            onClick={add}
            disabled={full || !draft.trim()}
            className="shrink-0 whitespace-nowrap"
          >
            添加
          </Button>
        </div>
      )}
      {problem && <p className="text-2xs text-error">{OPTION_PROBLEM_TEXT[problem]}</p>}
    </div>
  );
}
