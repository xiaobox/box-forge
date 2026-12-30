/**
 * 文本作品的轻量 Markdown 解析（text spec §5.1「保留换行，Markdown 轻渲染」）。
 * 只认：空行分段、段内换行、# / ## / ### 标题、- * • 无序列表、1. / 1) / 1、有序列表、**粗体**。
 * 有序列表保留原文序号（「3. 」开头就从 3 数起，空行隔开的松散列表各项仍是原序号）。
 * 嵌套列表支持一层：缩进比所在列表首项至少多 2（Tab 折 4 空格）的列表行挂到上一项下面。
 * 不产出 HTML 字符串，由组件按块渲染，杜绝注入。
 *
 * 不支持、按原样当正文显示的写法：代码块（```）与行内代码、表格、引用（>）、链接与图片、
 * 斜体与嵌套强调（*斜体*、***粗斜体***）、四级及以下标题。
 * 缩进的局限：两层以上的嵌套都并进第一层子列表；父项与子项之间隔了空行时，子项拍平成
 * 独立列表；列表项下缩进的续行文字当普通段落；缩进的代码或对齐文本不保留缩进。
 */

export interface InlinePart {
  text: string;
  bold: boolean;
}

/** 挂在某一项下面的子列表（只有一层，子项不再有子列表）。numbers[i] 是原文序号。 */
export type SubList =
  | { ordered: false; items: InlinePart[][] }
  | { ordered: true; items: InlinePart[][]; numbers: number[] };

export interface ListItem {
  parts: InlinePart[];
  /** 通常只有一个；子项有序 / 无序交替时按原顺序分成几段。 */
  sub?: SubList[];
}

export type TextBlock =
  | { type: "heading"; level: 1 | 2 | 3; parts: InlinePart[] }
  | { type: "list"; ordered: false; items: ListItem[] }
  /** numbers[i] 是第 i 项在原文里的序号。 */
  | { type: "list"; ordered: true; items: ListItem[]; numbers: number[] }
  | { type: "paragraph"; lines: InlinePart[][] };

const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const BULLET_RE = /^[-*•]\s+(.+)$/;
// 「1. 」「1) 」需要空白，「1、」可直接接正文；「2.5 倍速」不匹配。
const ORDERED_RE = /^(\d+)(?:[.)]\s+|、\s*)(.+)$/;
const BOLD_RE = /\*\*(.+?)\*\*/g;
const NESTED_MIN_EXTRA_INDENT = 2;

function indentOf(raw: string): number {
  let width = 0;
  for (const ch of raw) {
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 4;
    else break;
  }
  return width;
}

interface OpenList {
  ordered: boolean;
  indent: number;
  items: ListItem[];
  numbers: number[];
}

function addSubItem(parent: ListItem, ordered: boolean, parts: InlinePart[], num: number | null) {
  const subs = (parent.sub ??= []);
  let last = subs[subs.length - 1];
  if (!last || last.ordered !== ordered) {
    last = ordered ? { ordered: true, items: [], numbers: [] } : { ordered: false, items: [] };
    subs.push(last);
  }
  last.items.push(parts);
  if (last.ordered && num !== null) last.numbers.push(num);
}

export function parseInline(line: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let last = 0;
  for (const match of line.matchAll(BOLD_RE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: line.slice(last, index), bold: false });
    parts.push({ text: match[1], bold: true });
    last = index + match[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last), bold: false });
  return parts.length > 0 ? parts : [{ text: "", bold: false }];
}

export function parseLightMarkdown(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let paragraph: InlinePart[][] = [];
  let list: OpenList | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ type: "paragraph", lines: paragraph });
    paragraph = [];
  };
  const flushList = () => {
    if (list) {
      blocks.push(
        list.ordered
          ? { type: "list", ordered: true, items: list.items, numbers: list.numbers }
          : { type: "list", ordered: false, items: list.items },
      );
    }
    list = null;
  };

  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({
        type: "heading",
        level: heading[1].length as 1 | 2 | 3,
        parts: parseInline(heading[2]),
      });
      continue;
    }
    const bullet = BULLET_RE.exec(line);
    const ordered = bullet ? null : ORDERED_RE.exec(line);
    const item = ordered ?? bullet;
    if (item) {
      const isOrdered = ordered !== null;
      const parts = parseInline(ordered ? ordered[2] : item[1]);
      const num = ordered ? Number(ordered[1]) : null;
      const indent = indentOf(raw);
      flushParagraph();
      const parent = list?.items[list.items.length - 1];
      if (list && parent && indent >= list.indent + NESTED_MIN_EXTRA_INDENT) {
        addSubItem(parent, isOrdered, parts, num);
        continue;
      }
      if (list && list.ordered !== isOrdered) flushList();
      list ??= { ordered: isOrdered, indent, items: [], numbers: [] };
      list.items.push({ parts });
      if (num !== null) list.numbers.push(num);
      continue;
    }
    flushList();
    paragraph.push(parseInline(line));
  }
  flushParagraph();
  flushList();
  return blocks;
}

// 摘要是正文前 300 字，可能恰好截在粗体中间，残留的 ** 一并去掉。
function plainInline(parts: InlinePart[]): string {
  return parts.map((part) => (part.bold ? part.text : part.text.replace(/\*\*/g, ""))).join("");
}

/** 卡片 / 占位用的纯文本摘要：去掉标题、列表、粗体标记，列表换成「• 」与序号，块间不留空行。 */
export function toPlainText(text: string): string {
  const lines: string[] = [];
  for (const block of parseLightMarkdown(text)) {
    if (block.type === "heading") {
      lines.push(plainInline(block.parts));
    } else if (block.type === "list") {
      block.items.forEach((item, i) => {
        lines.push(`${block.ordered ? `${block.numbers[i]}. ` : "• "}${plainInline(item.parts)}`);
        for (const sub of item.sub ?? []) {
          sub.items.forEach((subItem, j) => {
            lines.push(`  ${sub.ordered ? `${sub.numbers[j]}. ` : "• "}${plainInline(subItem)}`);
          });
        }
      });
    } else {
      for (const line of block.lines) lines.push(plainInline(line));
    }
  }
  return lines.join("\n");
}
