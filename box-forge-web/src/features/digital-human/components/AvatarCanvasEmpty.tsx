import { Sparkles } from "lucide-react";
import { BoxMascot } from "../../../shared/loading";

interface Props {
  /** Called when user picks an example performance prompt. */
  onSelectExample?: (text: string) => void;
  /** compact：炉台下方的轻量空态（无 eyebrow、小标题、少留白）；默认 full 保持既有画布空态。 */
  variant?: "full" | "compact";
}

const EXAMPLE_PROMPTS = [
  "自信地介绍产品，面带微笑，轻微点头",
  "温柔地讲述一个故事，眼神柔和，娓娓道来",
  "热情洋溢地宣布好消息，挥手致意，神采飞扬",
  "认真地讲解知识点，偶尔停顿强调，目光专注",
];

export function AvatarCanvasEmpty({ onSelectExample, variant = "full" }: Props) {
  const compact = variant === "compact";
  function handleChipClick(text: string) {
    onSelectExample?.(text);
  }

  return (
    <div className="relative h-full overflow-hidden rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 backdrop-blur-md">
      {/* Atmospheric backdrop */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 anvil-grain opacity-30"
        style={{ backgroundColor: "transparent" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 50% 60% at 50% 35%, rgba(99,115,255,0.09), transparent 70%)",
        }}
      />

      <div
        className={
          "relative flex flex-col items-center justify-center text-center " +
          (compact ? "gap-4 px-6 py-8" : "min-h-[60vh] gap-7 px-6 py-16")
        }
      >
        <BoxMascot size={compact ? 40 : 56} />

        <div>
          {!compact && (
            <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
              · 工坊待命
            </p>
          )}
          {compact ? (
            <h3 className="font-display text-lg font-bold tracking-tight text-fg">
              还没出过炉
            </h3>
          ) : (
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-fg">
              上传形象，让它开口说话
            </h2>
          )}
          <p className={"text-sm text-fg-muted " + (compact ? "mt-1" : "mt-1.5")}>
            上传一张人物图 + 音频（或填写文字）→ 生成唇形同步的口播视频
          </p>
        </div>

        {/* Example performance prompt chips */}
        <div className="w-full max-w-2xl">
          <p className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-fg-subtle">
            <Sparkles size={12} strokeWidth={1.75} className="text-ember-text" />
            点击填入表演提示
          </p>
          <ul className="grid grid-cols-1 gap-2 text-left sm:grid-cols-2">
            {EXAMPLE_PROMPTS.map((text) => (
              <li key={text}>
                <button
                  type="button"
                  onClick={() => handleChipClick(text)}
                  title="点击填入左侧表演提示"
                  className="group flex min-h-[65px] w-full items-center justify-center rounded-lg border border-border bg-surface/60 px-3.5 py-3 text-center text-xs leading-relaxed text-fg-muted transition-colors duration-instant hover:border-ember-500/40 hover:bg-surface-2 hover:text-fg"
                >
                  <span className="line-clamp-2 w-full">{text}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
