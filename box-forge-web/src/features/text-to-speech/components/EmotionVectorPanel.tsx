import { Slider } from "../../../shared/components/forge/Slider";
import { cx } from "../../../shared/components/forge/utils";

/** 8 维顺序固定（后端契约 §4.2）：[高兴,生气,悲伤,害怕,厌恶,忧郁,惊讶,平静]。 */
const EMOTION_VECTOR_LABELS = [
  "高兴",
  "生气",
  "悲伤",
  "害怕",
  "厌恶",
  "忧郁",
  "惊讶",
  "平静",
] as const;

const DIM_COUNT = EMOTION_VECTOR_LABELS.length;
const DIM_MAX = 1.2;
const DIM_STEP = 0.05;
const SUM_MAX = 1.5;

interface Props {
  /** 空数组视为全 0（IndexTTS 未启用情绪向量时的 hook 默认态）。 */
  value: number[];
  onChange: (next: number[]) => void;
}

/**
 * IndexTTS 情绪向量控制面板：8 滑杆 + 底部总和进度条。上游对总和超限只回丑陋的
 * 500（spec §5.1 #4e），前后端必须双校验——本组件只做视觉提示，真正阻断提交
 * 在 useTtsForm.buildSubmitPayload。
 */
export function EmotionVectorPanel({ value, onChange }: Props) {
  const vec = value.length === DIM_COUNT ? value : new Array(DIM_COUNT).fill(0);
  const sum = vec.reduce((a, b) => a + b, 0);
  const overLimit = sum > SUM_MAX;
  const barWidth = Math.min(100, (sum / SUM_MAX) * 100);

  function setDim(i: number, v: number) {
    const next = [...vec];
    next[i] = v;
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border/60 bg-surface-2/30 p-3">
      {EMOTION_VECTOR_LABELS.map((label, i) => (
        <Slider
          key={label}
          label={label}
          value={vec[i]}
          min={0}
          max={DIM_MAX}
          step={DIM_STEP}
          valueLabel={vec[i].toFixed(2)}
          onValueChange={(v) => setDim(i, v)}
        />
      ))}
      <div className="mt-1 border-t border-border/50 pt-2.5">
        <div className="flex items-center justify-between text-2xs">
          <span className="text-fg-subtle">总和</span>
          <span className={cx("font-mono tabular-nums", overLimit ? "text-error" : "text-fg-muted")}>
            {sum.toFixed(2)} / {SUM_MAX}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div
            className={cx(
              "h-full rounded-full transition-[width] duration-instant",
              overLimit ? "bg-error" : "bg-ember-500",
            )}
            style={{ width: `${barWidth}%` }}
          />
        </div>
        {overLimit && (
          <p className="mt-1.5 text-2xs text-error">
            总和超过 {SUM_MAX}，请调低后再提交
          </p>
        )}
      </div>
    </div>
  );
}
