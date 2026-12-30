import { useId } from "react";

const MINI_RING_SIZE = 48;

export type MiniRingAccent = "ember" | "spark";

const RING_GRADIENT_STOPS: Record<MiniRingAccent, { from: string; to: string }> = {
  ember: { from: "var(--ember-700)", to: "var(--ember-500)" },
  spark: { from: "var(--spark-800)", to: "var(--spark-500)" },
};

interface Props {
  progress: number | null;
  elapsed: number;
  complete: boolean;
  accent: MiniRingAccent;
  /** 没有真实进度时按「已用 / 预计」估算环的走度（最多到 97%）。 */
  expectedSeconds?: number;
  /** 运行中的 ember 呼吸光晕（作品流在途卡用）；画布卡片里关掉：运行中是 spark 语义，密集处也不放无限循环的阴影动画。 */
  halo?: boolean;
}

/** 48px 迷你进度环：复用 ForgeRing 的 track / fill 样式，秒数放环下（ForgeRing 内嵌秒数固定 56px 字号，不随 size 缩）。
 *  `.forge-ring__fill` 的描边用 `url(#forge-ring-gradient)` 按 DOM 顺序解析——一页多个 tile
 *  (+ 可能同时存在的 ForgeRing) 若共用这个 id，会互相泄漏渐变（ForgeRing 在 85%+ 会切 iridescent
 *  三色，接口约定 规定 iridescent 只准用在 3 处）。每个实例用 useId() 生成专属 id，并在 fill
 *  circle 上内联 stroke 覆盖类选择器的 url(#forge-ring-gradient)。 */
export function MiniRing({ progress, elapsed, complete, accent, expectedSeconds = 120, halo = true }: Props) {
  const gradientId = `mini-ring-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const stops = RING_GRADIENT_STOPS[accent];
  const radius = MINI_RING_SIZE / 2 - 4;
  const circ = 2 * Math.PI * radius;
  const effective = complete ? 1 : (progress ?? Math.min(elapsed / expectedSeconds, 0.97));
  const offset = circ * (1 - Math.max(0, Math.min(effective, 1)));
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div
        className={"forge-ring" + (complete ? " forge-ring--complete" : halo ? " forge-ring--running" : "")}
        style={{ "--ring-size": `${MINI_RING_SIZE}px` } as React.CSSProperties}
      >
        <svg className="forge-ring__svg" viewBox={`0 0 ${MINI_RING_SIZE} ${MINI_RING_SIZE}`}>
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" style={{ stopColor: stops.from }} />
              <stop offset="100%" style={{ stopColor: stops.to }} />
            </linearGradient>
          </defs>
          <circle className="forge-ring__track" cx={MINI_RING_SIZE / 2} cy={MINI_RING_SIZE / 2} r={radius} />
          <circle
            className="forge-ring__fill"
            cx={MINI_RING_SIZE / 2}
            cy={MINI_RING_SIZE / 2}
            r={radius}
            style={{ stroke: `url(#${gradientId})` }}
            strokeDasharray={circ}
            strokeDashoffset={offset}
          />
        </svg>
      </div>
      <span className="font-display text-sm font-extrabold leading-none tabular text-fg">{Math.floor(elapsed)}s</span>
    </div>
  );
}
