/**
 * TTS 文本内标记纯函数（设计契约 §2 `text` 键的原文语法，spec
 * 接口约定 §7.2）：
 * - 停顿：`<#x#>`，x ∈ [0.01, 99.99]
 * - 语气词：`(word)`，仅 minimax speech-2.8 系 19 个固定词（`interjections` 非空时可用）
 *
 * 产品要求「用户不手写语法」——这些函数只服务可视化控件（工具条插入 / 高亮 backdrop
 * 层），不暴露给用户直接输入。
 */

/** minimax speech-2.8 系 19 个语气词标签（doc 逐字抄录，同 `_INTERJECTIONS_28`
 *  box-forge-api/app/providers/ucloud/minimax_speech.py）。findMarkups 只识别这
 *  个固定词表内的括号内容，避免把普通中文括号误判成标记。 */
const INTERJECTION_WORDS = new Set([
  "laughs",
  "chuckle",
  "coughs",
  "clear-throat",
  "groans",
  "breath",
  "pant",
  "inhale",
  "exhale",
  "gasps",
  "sniffs",
  "sighs",
  "snorts",
  "burps",
  "lip-smacking",
  "humming",
  "hissing",
  "emm",
  "sneezes",
]);

const PAUSE_MARKUP_RE = /<#(-?\d+(?:\.\d+)?)#>/g;
const INTERJECTION_RE = /\(([a-z-]+)\)/gi;

export interface MarkupHit {
  start: number;
  end: number;
  kind: "pause" | "interjection";
  /** 高亮层 tooltip 用的简短说明；pause 是「停顿 Ns」，interjection 是原词。 */
  label: string;
}

/** 把 markup 字符串插入到 `text` 的 `cursor` 位置，返回新文本 + 落在插入内容
 *  末尾的新光标（方便调用方 `textarea.setSelectionRange(cursor, cursor)`）。
 *  cursor 越界（负数 / 超过文本长度）会 clamp 到合法范围。 */
export function insertMarkup(
  text: string,
  cursor: number,
  markup: string,
): { text: string; cursor: number } {
  const pos = Math.max(0, Math.min(cursor, text.length));
  return {
    text: text.slice(0, pos) + markup + text.slice(pos),
    cursor: pos + markup.length,
  };
}

/** 秒数 → `<#x#>` 停顿标记原文。四舍五入到两位小数；整数 / 一位小数不补零
 *  （`Number.toString()` 天然去尾零，如 `2` → "2"，`1.5` → "1.5"）。 */
export function buildPauseMarkup(seconds: number): string {
  const rounded = Math.round(seconds * 100) / 100;
  return `<#${rounded}#>`;
}

/** 扫描文本，定位所有已知标记（停顿 + 语气词）的位置，按出现顺序排序。
 *  高亮 backdrop 层据此渲染染色 span（spec §7.2「标记可视化」）。 */
export function findMarkups(text: string): MarkupHit[] {
  const hits: MarkupHit[] = [];

  for (const m of text.matchAll(PAUSE_MARKUP_RE)) {
    if (m.index == null) continue;
    hits.push({
      start: m.index,
      end: m.index + m[0].length,
      kind: "pause",
      label: `停顿 ${m[1]}s`,
    });
  }

  for (const m of text.matchAll(INTERJECTION_RE)) {
    if (m.index == null) continue;
    const word = m[1].toLowerCase();
    if (!INTERJECTION_WORDS.has(word)) continue;
    hits.push({
      start: m.index,
      end: m.index + m[0].length,
      kind: "interjection",
      label: word,
    });
  }

  return hits.sort((a, b) => a.start - b.start);
}
