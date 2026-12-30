interface Props {
  size?: number;
  className?: string;
}

/** Empty states reuse the box-forge mark with a soft ember halo. */
export function BoxMascot({ size = 32, className = "" }: Props) {
  // Mark sits at ~70% of the chip so the halo has room to breathe around it.
  const markSize = Math.round(size * 0.72);
  return (
    <span
      className={"relative inline-flex items-center justify-center " + className}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <style>{`
        @keyframes forge-mascot-halo {
          0%, 100% { opacity: 0.22; transform: scale(0.94); }
          50%      { opacity: 0.42; transform: scale(1.06); }
        }
        @keyframes forge-mascot-rise {
          0%, 100% { transform: translateY(0); }
          50%      { transform: translateY(-1px); }
        }
        .fm-halo { animation: forge-mascot-halo 2.8s ease-in-out infinite; transform-origin: center; }
        .fm-mark { animation: forge-mascot-rise 2.8s ease-in-out infinite; transform-origin: center bottom; }
        @media (prefers-reduced-motion: reduce) {
          .fm-halo, .fm-mark { animation: none !important; }
        }
      `}</style>
      <span
        className="fm-halo pointer-events-none absolute inset-0 rounded-full"
        style={{
          background:
            "radial-gradient(circle at 50% 55%, rgb(var(--ember-500-rgb)/0.55) 0%, rgb(var(--ember-500-rgb)/0.25) 40%, transparent 72%)",
          filter: "blur(6px)",
        }}
      />
      <img
        src="/logo-mark.svg"
        alt=""
        width={markSize}
        height={markSize}
        className="fm-mark relative"
        draggable={false}
      />
    </span>
  );
}
