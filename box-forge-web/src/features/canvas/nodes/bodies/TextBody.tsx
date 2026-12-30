import { cx } from "../../../../shared/components/forge/utils";

/** 文本 / 便签卡片主体：文字本身（最多 6 行，保留换行）；空时一句浅色提示。 */
export function TextBody({ text, placeholder, muted = false }: { text: string; placeholder: string; muted?: boolean }) {
  if (!text) return <p className="text-xs text-fg-subtle">{placeholder}</p>;
  return (
    <p
      className={cx(
        "line-clamp-6 whitespace-pre-wrap break-words text-sm leading-relaxed",
        muted ? "text-fg-muted" : "text-fg",
      )}
    >
      {text}
    </p>
  );
}
