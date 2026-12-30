import type { Ref } from "../types";

/** 与后端 app/canvas/prompting.py 的 MARKER_RE 同一正则（第一部分 C6）。 */
const MARKER_SOURCE = String.raw`@\[\[(node|ref:edge|ref:asset):([A-Za-z0-9_-]{1,64})\]\]`;
const TRIGGERS = new Set(["@", "＠"]);
const QUERY_MAX = 20;

export type MentionTarget = { kind: "node" | "edge" | "asset"; id: string };

export function markerOf(target: MentionTarget): string {
  return target.kind === "node" ? `@[[node:${target.id}]]` : `@[[ref:${target.kind}:${target.id}]]`;
}

export function refTarget(ref: Ref): MentionTarget {
  return "edge" in ref ? { kind: "edge", id: ref.edge } : { kind: "asset", id: ref.asset };
}

export type PromptSegment = { type: "text"; text: string } | { type: "mention"; target: MentionTarget; raw: string };

export function parsePrompt(stored: string): PromptSegment[] {
  const out: PromptSegment[] = [];
  let cursor = 0;
  for (const match of stored.matchAll(new RegExp(MARKER_SOURCE, "g"))) {
    const index = match.index ?? 0;
    if (index > cursor) out.push({ type: "text", text: stored.slice(cursor, index) });
    const kind = match[1] === "node" ? "node" : match[1] === "ref:edge" ? "edge" : "asset";
    out.push({ type: "mention", target: { kind, id: match[2] }, raw: match[0] });
    cursor = index + match[0].length;
  }
  if (cursor < stored.length) out.push({ type: "text", text: stored.slice(cursor) });
  return out;
}

export interface MentionView {
  label: string;
  invalid: boolean;
}
export type LabelOf = (target: MentionTarget) => MentionView;

export interface DisplaySpan {
  start: number;
  end: number;
  storedStart: number;
  storedEnd: number;
  target: MentionTarget;
  view: MentionView;
}
export interface DisplayModel {
  display: string;
  spans: DisplaySpan[];
}
export interface EditResult {
  stored: string;
  model: DisplayModel;
  caret: number;
}

/** 存储串 → 显示串：每个标记显示成「@标签」。 */
export function toDisplay(stored: string, labelOf: LabelOf): DisplayModel {
  let display = "";
  let storedPos = 0;
  const spans: DisplaySpan[] = [];
  for (const segment of parsePrompt(stored)) {
    if (segment.type === "text") {
      display += segment.text;
      storedPos += segment.text.length;
      continue;
    }
    const view = labelOf(segment.target);
    const text = `@${view.label}`;
    spans.push({
      start: display.length,
      end: display.length + text.length,
      storedStart: storedPos,
      storedEnd: storedPos + segment.raw.length,
      target: segment.target,
      view,
    });
    display += text;
    storedPos += segment.raw.length;
  }
  return { display, spans };
}

export interface DisplayPiece {
  text: string;
  /** 引用段：有效 / 已失效；文字段为 null。 */
  mention: "valid" | "invalid" | null;
}

/** 显示串切成文字段与引用段（卡片上把引用画成标签，失效的标红）。 */
export function displayPieces(model: DisplayModel): DisplayPiece[] {
  const out: DisplayPiece[] = [];
  let cursor = 0;
  for (const span of model.spans) {
    if (span.start > cursor) out.push({ text: model.display.slice(cursor, span.start), mention: null });
    out.push({ text: model.display.slice(span.start, span.end), mention: span.view.invalid ? "invalid" : "valid" });
    cursor = span.end;
  }
  if (cursor < model.display.length) out.push({ text: model.display.slice(cursor), mention: null });
  return out;
}

/** 显示位置 → 存储位置；落在引用中间按引用末尾算。 */
export function displayToStoredIndex(model: DisplayModel, index: number): number {
  let delta = 0;
  for (const span of model.spans) {
    if (index <= span.start) break;
    if (index < span.end) return span.storedEnd;
    delta = span.storedEnd - span.end;
  }
  return index + delta;
}

export function storedToDisplayIndex(model: DisplayModel, index: number): number {
  let delta = 0;
  for (const span of model.spans) {
    if (index <= span.storedStart) break;
    if (index < span.storedEnd) return span.end;
    delta = span.end - span.storedEnd;
  }
  return index + delta;
}

/** 光标不停在引用中间：从左边移进来跳到末尾，从右边移进来跳到开头，点进来（previous 为空）落在近的一边。 */
export function snapCaret(model: DisplayModel, caret: number, previous: number | null): number {
  const span = model.spans.find((s) => caret > s.start && caret < s.end);
  if (!span) return caret;
  if (previous !== null && previous <= span.start) return span.end;
  if (previous !== null && previous >= span.end) return span.start;
  return caret - span.start < span.end - caret ? span.start : span.end;
}

/** 选区两端落在引用中间时向外扩到整段引用（输入法组字前先扩好，组字替换掉的就是整段引用，不必中途改写文本框）。 */
export function expandToMentions(model: DisplayModel, start: number, end: number): { start: number; end: number } {
  const inside = (index: number) => model.spans.find((s) => index > s.start && index < s.end);
  return { start: inside(start)?.start ?? start, end: inside(end)?.end ?? end };
}

function result(stored: string, labelOf: LabelOf, storedCaret: number): EditResult {
  const model = toDisplay(stored, labelOf);
  return { stored, model, caret: storedToDisplayIndex(model, storedCaret) };
}

/**
 * 文本框里的一次编辑换算回存储串：按公共前缀 / 后缀（有光标时以光标为界，消除「删的是哪个相同字」的歧义）
 * 找出改动的一段；碰到引用的删除 / 替换整段删掉引用，落在引用中间的纯插入挪到引用后面。
 */
export function applyDisplayEdit(stored: string, labelOf: LabelOf, nextDisplay: string, caret?: number): EditResult {
  const model = toDisplay(stored, labelOf);
  const before = model.display;
  const bound = caret ?? nextDisplay.length;
  let prefix = 0;
  const prefixMax = Math.min(before.length, nextDisplay.length, bound);
  while (prefix < prefixMax && before[prefix] === nextDisplay[prefix]) prefix += 1;
  let suffix = 0;
  const suffixMax = Math.min(before.length - prefix, nextDisplay.length - Math.max(prefix, caret ?? prefix));
  while (suffix < suffixMax && before[before.length - 1 - suffix] === nextDisplay[nextDisplay.length - 1 - suffix]) {
    suffix += 1;
  }
  let start = prefix;
  let end = before.length - suffix;
  const inserted = nextDisplay.slice(prefix, nextDisplay.length - suffix);
  if (start === end) {
    const inside = model.spans.find((s) => start > s.start && start < s.end);
    if (inside) {
      start = inside.end;
      end = inside.end;
    }
  } else {
    for (const span of model.spans) {
      if (span.start < end && span.end > start) {
        start = Math.min(start, span.start);
        end = Math.max(end, span.end);
      }
    }
  }
  const storedStart = displayToStoredIndex(model, start);
  const storedEnd = displayToStoredIndex(model, end);
  return result(stored.slice(0, storedStart) + inserted + stored.slice(storedEnd), labelOf, storedStart + inserted.length);
}

/** 用引用替换显示串里的一段（通常是「@查询词」）。 */
export function insertMention(
  stored: string,
  labelOf: LabelOf,
  range: { start: number; end: number },
  target: MentionTarget,
): EditResult {
  const model = toDisplay(stored, labelOf);
  const storedStart = displayToStoredIndex(model, range.start);
  const storedEnd = displayToStoredIndex(model, range.end);
  const marker = markerOf(target);
  return result(stored.slice(0, storedStart) + marker + stored.slice(storedEnd), labelOf, storedStart + marker.length);
}

/** 光标前正在输入的「@查询词」：遇到空白、引用或太长就不算。 */
export function mentionQueryAt(model: DisplayModel, caret: number): { start: number; query: string } | null {
  for (let i = caret - 1; i >= 0 && caret - i <= QUERY_MAX + 1; i -= 1) {
    if (model.spans.some((s) => i >= s.start && i < s.end)) return null;
    const ch = model.display[i];
    if (TRIGGERS.has(ch)) return { start: i, query: model.display.slice(i + 1, caret) };
    if (/\s/.test(ch)) return null;
  }
  return null;
}
