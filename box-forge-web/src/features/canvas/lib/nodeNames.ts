import type { CanvasSnapshot, NodeType } from "../types";
import { NODE_SPECS } from "./nodeRegistry";
import { hasNul, pyStrip } from "./pyText";

export const NODE_NAME_MAX = 30;
export const CANVAS_TITLE_MAX = 60;
const NOTE_NAME = "说明";

export function codePointLength(text: string): number {
  return [...text].length;
}

/** 去首尾空白、按码位截到 max 个字；截断处若落在空白上再去一次，服务端改名不收首尾空白。 */
export function clampName(raw: string, max = NODE_NAME_MAX): string {
  return pyStrip([...pyStrip(raw)].slice(0, max).join(""));
}

/** 名称校验（按服务端规则去首尾空白后 1–max 个字，按码位计；不含 NUL）；合格返回 null。 */
export function nameProblem(raw: string, max: number): string | null {
  if (hasNul(raw)) return "名称里有不支持的字符";
  const length = codePointLength(pyStrip(raw));
  return length >= 1 && length <= max ? null : `名称需要 1–${max} 个字`;
}

/**
 * 同名的按出现顺序加序号区分：第一个原名，第二个起「名称（2）」「名称（3）」（第一部分 C6：只是列表里的区分，
 * 节点自己的名称不变）。@ 候选与浮层里「没接到位置的连线」用同一口径。
 */
export function numberDuplicateNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name}（${count}）`;
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function nextName(snapshot: CanvasSnapshot, prefix: string): string {
  const pattern = new RegExp(`^${escapeRegExp(prefix)} (\\d+)$`);
  let max = 0;
  for (const node of Object.values(snapshot.nodes)) {
    const match = pattern.exec(node.name);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return clampName(`${prefix} ${max + 1}`);
}

/** 默认名称：一律「界面名 + 序号」，如「图片生成 1」「上传 1」「资源库 1」；便签默认「说明」（spec §3.2 / PRD §6.5）。 */
export function nameForNewNode(snapshot: CanvasSnapshot, type: NodeType): string {
  return type === "note" ? NOTE_NAME : nextName(snapshot, NODE_SPECS[type].label);
}
