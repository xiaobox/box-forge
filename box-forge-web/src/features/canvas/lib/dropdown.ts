import type { CanvasOp, DropdownData } from "../types";
import { jsonEqual } from "./canvasOps";
import { hasNul, pyStrip } from "./pyText";

export const DROPDOWN_MAX_OPTIONS = 50;
export const DROPDOWN_OPTION_MAX = 200;

export type OptionProblem = "empty" | "duplicate" | "too_long" | "too_many" | "invalid";

export const OPTION_PROBLEM_TEXT: Record<OptionProblem, string> = {
  empty: "选项不能为空",
  duplicate: "这个选项已经有了",
  too_long: `单个选项最多 ${DROPDOWN_OPTION_MAX} 个字`,
  too_many: `最多 ${DROPDOWN_MAX_OPTIONS} 个选项`,
  invalid: "选项里有不支持的字符",
};

type Result = { data: DropdownData } | { problem: OptionProblem };

function check(options: readonly string[], value: string, skipIndex = -1): OptionProblem | null {
  if (hasNul(value)) return "invalid";
  if (value === "") return "empty";
  if ([...value].length > DROPDOWN_OPTION_MAX) return "too_long";
  if (options.some((o, i) => i !== skipIndex && o === value)) return "duplicate";
  return null;
}

export function addOption(data: DropdownData, raw: string): Result {
  if (data.options.length >= DROPDOWN_MAX_OPTIONS) return { problem: "too_many" };
  const value = pyStrip(raw);
  const problem = check(data.options, value);
  return problem ? { problem } : { data: { ...data, options: [...data.options, value] } };
}

/** 删掉当前选中项时同一次写入清空选中（spec §4.2）。 */
export function removeOption(data: DropdownData, option: string): DropdownData {
  return {
    options: data.options.filter((o) => o !== option),
    selected: data.selected === option ? null : data.selected,
  };
}

export function renameOption(data: DropdownData, index: number, raw: string): Result {
  const value = pyStrip(raw);
  const problem = check(data.options, value, index);
  if (problem) return { problem };
  const previous = data.options[index];
  const options = data.options.map((o, i) => (i === index ? value : o));
  return { data: { options, selected: data.selected === previous ? value : data.selected } };
}

export function selectOption(data: DropdownData, option: string): DropdownData {
  return data.options.includes(option) ? { ...data, selected: option } : data;
}

/**
 * 选项编辑的属性级写入（不整份覆盖 data，与卡片上「只改 selected」一致）：
 * - 只写变了的字段；options 带 if_match（另一页签同时改了选项时这次被拒并说明，不互相覆盖）；
 * - 删掉选中项：先清空 selected 再改 options，每条单独都合规（服务端逐条校验）；
 * - 改名选中项：options 与 selected 必须一起变，用一条带 if_match 的整份 data 写入。
 */
export function dropdownOps(nodeId: string, before: DropdownData, next: DropdownData): CanvasOp[] {
  const base = ["nodes", nodeId, "data"];
  const optionsChanged = !jsonEqual(before.options, next.options);
  const selectedChanged = before.selected !== next.selected;
  if (optionsChanged && selectedChanged && next.selected !== null) {
    return [{ op: "set", path: base, value: next, if_match: before }];
  }
  const ops: CanvasOp[] = [];
  if (selectedChanged) ops.push({ op: "set", path: [...base, "selected"], value: next.selected });
  if (optionsChanged) ops.push({ op: "set", path: [...base, "options"], value: next.options, if_match: before.options });
  return ops;
}
