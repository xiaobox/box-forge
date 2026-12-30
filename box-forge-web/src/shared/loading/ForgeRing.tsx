interface Props {
  /** 0..1, or null when no progress signal (fall back to elapsed/expected) */
  progress: number | null;
  /** Seconds since task started — drives the displayed number */
  elapsed: number;
  /** Pixel size; default 180 */
  size?: number;
  /** Whether the task is still running (drives pulse halo + iridescent overlay) */
  running?: boolean;
  /** Expected duration in seconds — used as fallback when progress is null */
  expectedSeconds?: number;
  /** 完成瞬间：snap 到 360° + 一次 glow 脉冲后整环淡出（forge-ring--complete）。
   *  设为 true 时压过 running 的呼吸光晕。 */
  complete?: boolean;
}

export function ForgeRing({
  progress,
  elapsed,
  size = 180,
  running = true,
  expectedSeconds = 90,
  complete = false,
}: Props) {
  // Compute effective progress: prefer prop, else elapsed/expected clamped 0..0.97
  // (never reaches 1 by elapsed alone)
  const effective = complete
    ? 1
    : progress ?? Math.min(elapsed / expectedSeconds, 0.97);

  const radius = size / 2 - 6;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - Math.max(0, Math.min(effective, 1)));

  // Iridescent kicks in at 85%+
  const showIridescent = effective >= 0.85;

  return (
    <div
      className={
        "forge-ring" +
        (complete
          ? " forge-ring--complete"
          : running
            ? " forge-ring--running"
            : "")
      }
      style={{ "--ring-size": `${size}px` } as React.CSSProperties}
    >
      <svg className="forge-ring__svg" viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id="forge-ring-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            {showIridescent ? (
              <>
                <stop offset="0%" stopColor="var(--ember-500)" />
                <stop offset="50%" stopColor="var(--ember-400)" />
                <stop offset="100%" stopColor="var(--ember-300)" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="var(--ember-700)" />
                <stop offset="100%" stopColor="var(--ember-500)" />
              </>
            )}
          </linearGradient>
        </defs>
        <circle className="forge-ring__track" cx={size / 2} cy={size / 2} r={radius} />
        <circle
          className="forge-ring__fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="forge-ring__elapsed tabular">{Math.floor(elapsed)}s</span>
    </div>
  );
}
