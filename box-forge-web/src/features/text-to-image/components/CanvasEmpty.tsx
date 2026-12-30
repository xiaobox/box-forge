import { Sparkles } from "lucide-react";
import { BoxMascot } from "../../../shared/loading";

interface Props {
  kind: "image" | "video";
  examples: string[];
  onPickExample: (text: string) => void;
  /** compact：炉台下方的轻量空态（无 eyebrow、小标题、少留白）；默认 full 保持既有画布空态。 */
  variant?: "full" | "compact";
}

export function CanvasEmpty({ kind, examples, onPickExample, variant = "full" }: Props) {
  const compact = variant === "compact";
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
            "radial-gradient(ellipse 50% 60% at 50% 35%, rgb(var(--ember-500-rgb)/0.10), transparent 70%)",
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
              等你给个 prompt
            </h2>
          )}
          <p className={"text-sm text-fg-muted " + (compact ? "mt-1" : "mt-1.5")}>
            {kind === "image"
              ? "描述你想生成的画面 — 风格、主体、氛围，越具体越好。"
              : "描述镜头运动、主体动作、节奏 — 视频慢，多想几秒值得。"}
          </p>
        </div>

        {/* Example prompt chips */}
        <div className="w-full max-w-2xl">
          <p className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-fg-subtle">
            <Sparkles size={12} strokeWidth={1.75} className="text-ember-text" />
            点一下试个 prompt
          </p>
          <ul className="grid grid-cols-1 gap-2 text-left sm:grid-cols-2">
            {examples.map((text) => (
              <li key={text}>
                <button
                  type="button"
                  onClick={() => onPickExample(text)}
                  className="group block w-full rounded-lg border border-border bg-surface/60 px-3.5 py-3 text-xs leading-relaxed text-fg-muted transition-colors duration-instant hover:border-ember-500/40 hover:bg-surface-2 hover:text-fg"
                >
                  <span className="line-clamp-2">{text}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
