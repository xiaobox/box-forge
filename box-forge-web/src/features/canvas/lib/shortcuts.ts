export type CanvasShortcut = "undo" | "redo";

type KeyEventLike = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/** 苹果系统用 ⌘，其余用 Ctrl。 */
export function isApplePlatform(): boolean {
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

/**
 * 画布的撤销 / 重做快捷键：Mac 上 ⌘Z / ⇧⌘Z；其他系统 Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z。
 * 另一套修饰键（Mac 上的 Ctrl、Windows 上的 Win 键）和多按 Alt 都不算，⌘Y 留给浏览器（Mac 上是打开历史记录）。
 */
export function canvasShortcut(event: KeyEventLike, apple: boolean): CanvasShortcut | null {
  const primary = apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!primary || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !apple && !event.shiftKey) return "redo";
  return null;
}
