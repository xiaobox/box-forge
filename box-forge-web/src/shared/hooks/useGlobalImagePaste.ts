import { useEffect } from "react";
import { extractImagesFromClipboard } from "../../lib/clipboardImage";

/**
 * 在 document 级监听 ⌘V，让用户在页面任何位置（除文本输入框外）粘贴图片都生效。
 * 解决「先点哪儿再 ⌘V」的发现性问题 —— 复制图 → 切回 tab → ⌘V → 自动塞进第一个空槽。
 *
 * 跳过条件：焦点在 INPUT / TEXTAREA / contenteditable 时让原生文本粘贴走，不劫持。
 */
export function useGlobalImagePaste(
  onFiles: (files: File[]) => void | Promise<void>,
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) return;
    function handler(e: ClipboardEvent) {
      // 用 event.target 而非 document.activeElement —— 后者在 jsdom 不一定跟焦点同步。
      // paste 事件天然 fire 在 focused 元素上，target 就是当前输入位置。
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        const editable =
          target.isContentEditable ||
          target.getAttribute("contenteditable") === "true";
        if (tag === "INPUT" || tag === "TEXTAREA" || editable) {
          return;
        }
      }
      const files = extractImagesFromClipboard(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      void onFiles(files);
    }
    document.addEventListener("paste", handler);
    return () => {
      document.removeEventListener("paste", handler);
    };
  }, [onFiles, enabled]);
}
