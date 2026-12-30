/**
 * 提示词框自己的撤销历史：记的是存储串（含引用标记），不是文本框里的字。
 * 浏览器原生撤销只认文本框的字：把整段删掉的标签撤回来时得到的是同样字样的普通文字，标记就丢了；
 * 所以框内的撤销 / 重做一律走这份历史。
 */

/** 一个历史点：存储串与光标（光标记存储串里的位置，标签名变了也落得准）。 */
export interface HistoryPoint {
  stored: string;
  caret: number;
}

/** insert / delete：普通打字、删字（连续的合并成一步）；compose：输入法一次组字；other：插入 / 删掉引用等，单独一步。 */
export type EditKind = "insert" | "delete" | "compose" | "other";

export interface PromptHistory {
  points: readonly HistoryPoint[];
  index: number;
  /** 上一次记录的编辑：判断这一次能不能并进去。撤销、重做、开始组字后清空。 */
  last: { kind: EditKind; at: number } | null;
}

/** 连续打字间隔不超过这么久算同一步（与浏览器自己的撤销粒度相近）。 */
export const HISTORY_MERGE_MS = 1000;
export const HISTORY_MAX = 100;

export function startHistory(point: HistoryPoint): PromptHistory {
  return { points: [point], index: 0, last: null };
}

/** 下一次编辑另起一步（输入法开始新的一次组字时）。 */
export function breakMerge(history: PromptHistory): PromptHistory {
  return history.last === null ? history : { ...history, last: null };
}

function canMerge(history: PromptHistory, point: HistoryPoint, kind: EditKind, now: number): boolean {
  const { last, index } = history;
  if (!last || last.kind !== kind || index === 0) return false;
  if (kind === "compose") return true;
  if (kind === "other" || now - last.at >= HISTORY_MERGE_MS) return false;
  const current = history.points[index];
  const delta = point.stored.length - current.stored.length;
  // 光标连着上一次：往后打字，或往前（退格）/ 原地（向后删）删字
  if (kind === "insert") return delta > 0 && point.caret - delta === current.caret;
  return delta < 0 && (point.caret === current.caret + delta || point.caret === current.caret);
}

/**
 * 记下一次编辑后的状态；撤销过再改会丢掉能重做的那几步。beforeCaret 是这次编辑前的光标（存储串里的位置）：
 * 另起一步时记到「撤销要回到的那一步」上，撤销后光标落在改动处，而不是那一步当初打完字的地方。
 */
export function recordEdit(
  history: PromptHistory,
  point: HistoryPoint,
  kind: EditKind,
  now: number,
  beforeCaret?: number,
): PromptHistory {
  if (point.stored === history.points[history.index].stored) return history;
  const kept = history.points.slice(0, history.index + 1);
  if (canMerge(history, point, kind, now)) {
    kept[kept.length - 1] = point;
    return { points: kept, index: kept.length - 1, last: { kind, at: now } };
  }
  if (beforeCaret !== undefined) kept[kept.length - 1] = { ...kept[kept.length - 1], caret: beforeCaret };
  const points = [...kept, point].slice(-HISTORY_MAX);
  return { points, index: points.length - 1, last: { kind, at: now } };
}

export function stepHistory(
  history: PromptHistory,
  direction: "undo" | "redo",
): { history: PromptHistory; point: HistoryPoint } | null {
  const index = history.index + (direction === "undo" ? -1 : 1);
  if (index < 0 || index >= history.points.length) return null;
  return { history: { ...history, index, last: null }, point: history.points[index] };
}
