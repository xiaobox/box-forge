import { useRef, type CSSProperties } from "react";
import type { SpriteMethod } from "../../../lib/types";

const METHOD_LABELS: Record<SpriteMethod, string> = {
  auto: "自动",
  chroma: "色键",
  matting: "AI",
};

const METHOD_HINTS: Record<SpriteMethod, string> = {
  auto: "看背景自动选：纯色底走色键，杂乱底走 AI。拿不准就用它。",
  chroma: "适合纯色背景（绿幕 / 蓝幕 / 白底）。又快又准、边缘干净。",
  matting: "用 AI 识别主体，适合杂乱 / 渐变 / 照片背景。更通用但更慢。",
};

const SENS_MIN = 0.6;
const SENS_MAX = 2.0;
const SENS_SAFE = 1.6;
const STEP = 0.05;
const pct = (v: number) => ((v - SENS_MIN) / (SENS_MAX - SENS_MIN)) * 100;
const snap = (v: number) =>
  Math.min(SENS_MAX, Math.max(SENS_MIN, Math.round(v / STEP) * STEP));

interface Props {
  method: SpriteMethod;
  setMethod: (m: SpriteMethod) => void;
  sensitivity: number;
  setSensitivity: (v: number) => void;
  minArea: number;
  setMinArea: (v: number) => void;
  pad: number;
  setPad: (v: number) => void;
  availableMethods: readonly SpriteMethod[];
  onRun: () => void;
  running: boolean;
  canRun: boolean;
}

export function SpriteParamsPanel(p: Props) {
  return (
    <div>
      <div className="sp-field-label">去背方式</div>
      <div className="sp-seg" role="group" aria-label="去背方式">
        {p.availableMethods.map((m) => (
          <button
            key={m}
            type="button"
            className={p.method === m ? "active" : ""}
            onClick={() => p.setMethod(m)}
          >
            {METHOD_LABELS[m]}
          </button>
        ))}
      </div>
      <p className="sp-method-hint">{METHOD_HINTS[p.method]}</p>

      <Sensitivity value={p.sensitivity} onChange={p.setSensitivity} />

      <div className="sp-steppers">
        <div>
          <div className="sp-field-label">最小面积</div>
          <Stepper label="最小面积" value={p.minArea} step={100} min={0} onChange={p.setMinArea} />
        </div>
        <div>
          <div className="sp-field-label">留白 px</div>
          <Stepper label="留白" value={p.pad} step={1} min={0} onChange={p.setPad} />
        </div>
      </div>

      <button
        type="button"
        className={`sp-run${p.running ? " busy" : ""}`}
        onClick={p.onRun}
        disabled={p.running || !p.canRun}
      >
        <span className="sp-dots" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        <span>{p.running ? "提取中…" : "开始提取"}</span>
      </button>
      <div className="sp-run-cap">gx = G − max(R,B) · 连通域切分</div>
    </div>
  );
}

function Sensitivity({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const over = value > SENS_SAFE;
  const valPct = `${pct(value).toFixed(1)}%`;
  const gx = Math.round(85 + (1 - value) * 40);

  function fromClientX(clientX: number) {
    const t = trackRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    onChange(snap(SENS_MIN + ratio * (SENS_MAX - SENS_MIN)));
  }

  return (
    <div>
      <div className="sp-slider-head">
        <span className="lbl">灵敏度</span>
        <span className={`val${over ? " warn" : ""}`}>{value.toFixed(2)}</span>
      </div>
      <div
        ref={trackRef}
        className={`sp-track${over ? " over" : ""}`}
        style={{ "--sp-safe": `${pct(SENS_SAFE).toFixed(1)}%` } as CSSProperties}
        role="slider"
        tabIndex={0}
        aria-label="灵敏度"
        aria-valuemin={SENS_MIN}
        aria-valuemax={SENS_MAX}
        aria-valuenow={value}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging.current) fromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") onChange(snap(value - STEP));
          if (e.key === "ArrowRight") onChange(snap(value + STEP));
        }}
      >
        <span className="bgline" />
        <span className="danger" />
        <span className="fill" style={{ width: valPct }} />
        <span className="safe-mark" />
        <span className="knob" style={{ left: valPct }} />
      </div>
      <div className="sp-safe-axis">
        <span className="sp-safe-tick">安全 ≤ {SENS_SAFE.toFixed(1)}</span>
      </div>
      <div className={`sp-slider-cap${over ? " warn" : ""}`}>
        {over
          ? `⚠ 已超安全值 · 前景阈值 gx ≤ ${gx} · 可能误伤前景`
          : `前景阈值 gx ≤ ${gx} · 高 = 更激进去背`}
      </div>
    </div>
  );
}

function Stepper({
  label,
  value,
  step,
  min,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  min: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="sp-stepper">
      <button type="button" aria-label={`${label}减少`} onClick={() => onChange(Math.max(min, value - step))}>
        −
      </button>
      <span className="val">{value}</span>
      <button type="button" aria-label={`${label}增加`} onClick={() => onChange(value + step)}>
        +
      </button>
    </div>
  );
}
