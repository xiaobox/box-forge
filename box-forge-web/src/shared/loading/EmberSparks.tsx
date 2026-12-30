import { useMemo } from "react";

interface Props {
  count?: number;
  /** Container className passthrough */
  className?: string;
}

export function EmberSparks({ count = 8, className = "" }: Props) {
  const sparks = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        key: i,
        left: `${Math.random() * 100}%`,
        bottom: `${Math.random() * 30}%`,
        duration: `${3 + Math.random() * 3}s`,
        delay: `${Math.random() * 4}s`,
        size: `${4 + Math.random() * 3}px`,
      })),
    [count],
  );

  return (
    <div className={"pointer-events-none absolute inset-0 overflow-hidden " + className}>
      {sparks.map((s) => (
        <div
          key={s.key}
          className="ember-spark"
          style={
            {
              left: s.left,
              bottom: s.bottom,
              width: s.size,
              height: s.size,
              "--ember-duration": s.duration,
              "--ember-delay": s.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
