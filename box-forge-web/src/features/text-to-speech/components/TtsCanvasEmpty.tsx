import { Sparkles } from "lucide-react";
import { BoxMascot } from "../../../shared/loading";

const EXAMPLE_SCRIPTS = [
  "欢迎来到 box-forge，把你的想象锻造成看得见、听得见的作品。",
  "本周版本更新：发现页新增团队筛选，操作更丝滑，欢迎体验。",
  "叮，锻造完成！你的作品已经出炉，快去我的作品里看看吧。",
  "各位玩家，新赛季即将开启，敬请期待更多惊喜内容。",
];

interface Props {
  onPickExample: (text: string) => void;
  /** compact：炉台下方的轻量空态（无 eyebrow、小标题、少留白）；默认 full 保持既有画布空态。 */
  variant?: "full" | "compact";
}

export function TtsCanvasEmpty({ onPickExample, variant = "full" }: Props) {
  const compact = variant === "compact";
  return (
    <div className="relative h-full overflow-hidden rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 backdrop-blur-md">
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
            "radial-gradient(ellipse 50% 60% at 50% 35%, rgb(var(--spark-500-rgb) / 0.10), transparent 70%)",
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
              写点文字，锻造成声音
            </h2>
          )}
          <p className={"text-sm text-fg-muted " + (compact ? "mt-1" : "mt-1.5")}>
            选个音色，配上语速、情绪、语种 — 文字转语音，一次到位。
          </p>
        </div>

        <div className="w-full max-w-2xl">
          <p className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-fg-subtle">
            <Sparkles size={12} strokeWidth={1.75} className="text-spark-500" />
            点一下试个文案
          </p>
          <ul className="grid grid-cols-1 gap-2 text-left sm:grid-cols-2">
            {EXAMPLE_SCRIPTS.map((text) => (
              <li key={text}>
                <button
                  type="button"
                  onClick={() => onPickExample(text)}
                  className="group flex h-full w-full items-center rounded-lg border border-border bg-surface/60 px-3.5 py-3 text-xs leading-relaxed text-fg-muted transition-colors duration-instant hover:border-spark-500/40 hover:bg-surface-2 hover:text-fg"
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
