import type { CanvasProblem } from "../types";

const ALIAS: Readonly<Record<string, string>> = {
  ref: "prompt",
  request: "params",
  seed: "params",
  negative_prompt: "params",
  shots: "params",
  voice: "params",
  style: "params",
};
const FOCUSABLE = 'textarea:not([disabled]), input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 问题的 field（第一部分 C4）落到浮层里哪一块。 */
export function fieldTarget(field: string): string {
  return field.startsWith("params.") ? "params" : (ALIAS[field] ?? field);
}

export type ProblemLocation =
  /** 本节点浮层里的某个控件。 */
  | { kind: "field"; field: string }
  /** 画布上的另一个节点（上游问题记在上游节点上）。 */
  | { kind: "canvas"; nodeId: string }
  /** 连进来却没接到任何位置的连线（问题记在来源节点、field = upstream）：浮层上游区里列着它，可断开或定位。 */
  | { kind: "unbound"; sourceId: string };

/** 点一条问题该去哪儿；节点已不在（field = node）没有可定位的地方。 */
export function problemLocation(problem: CanvasProblem, nodeId: string): ProblemLocation | null {
  if (problem.field === "node") return null;
  if (problem.field === "upstream" && problem.code === "overflow_pending") return { kind: "unbound", sourceId: problem.node_id };
  if (problem.field === "upstream" || problem.node_id !== nodeId) return { kind: "canvas", nodeId: problem.node_id };
  return { kind: "field", field: problem.field };
}

function focusWithin(scope: HTMLElement): void {
  scope.scrollIntoView?.({ block: "nearest" });
  const target = scope.matches(FOCUSABLE) ? scope : scope.querySelector<HTMLElement>(FOCUSABLE);
  target?.focus();
}

/** 提示词里第一个失效的引用在文本框里的位置（高亮层与文本框逐字对齐：按高亮层前面各段的字数算）。 */
function selectInvalidMention(box: HTMLElement): void {
  if (!(box instanceof HTMLTextAreaElement)) return;
  const backdrop = box.parentElement?.querySelector("[data-prompt-backdrop]");
  const invalid = backdrop?.querySelector("[data-mention][data-invalid]");
  if (!backdrop || !invalid) return;
  let start = 0;
  for (const piece of backdrop.children) {
    if (piece === invalid) break;
    start += piece.textContent?.length ?? 0;
  }
  box.setSelectionRange(start, start + (invalid.textContent?.length ?? 0));
}

/** 在当前浮层里定位到问题对应的控件：滚到可见、聚焦第一个能操作的（参数优先聚焦标了不合法的那一组）。 */
export function focusInspectorField(field: string): boolean {
  const root = document.querySelector("[data-canvas-inspector]");
  const block = root?.querySelector<HTMLElement>(`[data-inspector-field="${fieldTarget(field)}"]`);
  if (!block) return false;
  const invalid = fieldTarget(field) === "params" ? block.querySelector<HTMLElement>('[aria-invalid="true"]') : null;
  focusWithin(invalid ?? block);
  // 引用失效：后端只说「有失效的引用」，选中那个标红的标签让人看出是哪一处
  if (field === "ref") selectInvalidMention(block);
  return true;
}

/**
 * 点一条问题（或被检查拦下时的第一条）：本节点的字段在浮层里聚焦；上游的在画布上选中并定位那个节点；
 * 没接到位置的连线定位到浮层上游区里那一行（找不到那一行时退回画布定位）。返回是否定位到了。
 */
export function locateProblem(problem: CanvasProblem, nodeId: string, focusNode: (id: string) => void): boolean {
  const location = problemLocation(problem, nodeId);
  if (!location) return false;
  if (location.kind === "field") return focusInspectorField(location.field);
  if (location.kind === "unbound") {
    const rows = document.querySelector("[data-canvas-inspector]")?.querySelectorAll<HTMLElement>("[data-unbound-source]") ?? [];
    const row = [...rows].find((el) => el.dataset.unboundSource === location.sourceId);
    if (row) {
      focusWithin(row);
      return true;
    }
    focusNode(location.sourceId);
    return true;
  }
  focusNode(location.nodeId);
  return true;
}
