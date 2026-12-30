import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** 作品详情提示词小标题旁的「复制」：复制后 1.5 秒显示「已复制」。剪贴板被拒（非安全上下文等）时不提示，用户可手动选中。 */
export function PromptCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板被拒：不提示
    }
  }
  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 rounded-md bg-surface-2/70 px-2.5 py-1 text-xs text-fg-muted transition-colors duration-instant hover:bg-surface-3 hover:text-fg"
    >
      {copied ? (
        <>
          <Check size={12} strokeWidth={2} className="text-success" />
          已复制
        </>
      ) : (
        <>
          <Copy size={12} strokeWidth={1.75} />
          复制
        </>
      )}
    </button>
  );
}
