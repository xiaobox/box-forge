import { cx } from "../../../shared/components/forge/utils";

/**
 * 情绪选择器：emoji 情绪卡网格。相比纯文字 chips，emoji 是情绪最直觉的视觉语言，
 * 一眼可扫读；选中态走 forge 浅染（ember/15 + ring + ember-text），与参数 chip 同语义。
 * 未知情绪 key 回退到麦克风图标 + 原样 label（不阻塞后端新增情绪上线）。
 */
const EMOTION_EMOJI: Record<string, string> = {
  happy: "😄",
  sad: "😢",
  angry: "😠",
  fearful: "😨",
  disgusted: "🤢",
  surprised: "😲",
  calm: "😌",
  fluent: "🎭",
  whisper: "🤫",
};

interface Props {
  emotions: string[];
  value: string;
  onChange: (value: string) => void;
  labelOf: (key: string) => string;
  /** 画布浮层：五列、小卡片。 */
  compact?: boolean;
  /** 再点一下已选的情绪即取消（画布「声音要求」可选；语音页不开）。 */
  allowClear?: boolean;
}

export function EmotionPicker({ emotions, value, onChange, labelOf, compact = false, allowClear = false }: Props) {
  return (
    <div role="group" aria-label="情绪" className={compact ? "grid grid-cols-5 gap-1.5" : "grid grid-cols-4 gap-2"}>
      {emotions.map((key) => {
        const active = key === value;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active && allowClear ? "" : key)}
            className={cx(
              compact
                ? "flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5"
                : "flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2.5",
              "transition-[background-color,border-color,color,transform,box-shadow] duration-short ease-move",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
              active
                ? "border-ember-500/50 bg-ember-500/15 text-ember-text shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.14),0_6px_16px_-10px_rgb(var(--ember-500-rgb)/0.5)]"
                : "border-border bg-surface-2/60 text-fg-muted hover:border-border-strong hover:bg-surface-2 hover:text-fg",
            )}
          >
            <span
              aria-hidden
              className={cx(
                compact
                  ? "text-base leading-none transition-transform duration-short"
                  : "text-xl leading-none transition-transform duration-short",
                active && "scale-110",
              )}
            >
              {EMOTION_EMOJI[key] ?? "🎙️"}
            </span>
            <span className={compact ? "text-2xs font-medium" : "text-xs font-medium tracking-[-0.005em]"}>
              {labelOf(key)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
