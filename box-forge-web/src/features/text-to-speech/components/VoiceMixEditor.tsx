import { Plus, Trash2 } from "lucide-react";
import type { TimberWeight } from "../../../shared/generation-params/types";
import type { TtsVoice } from "../../../lib/types";
import { Slider } from "../../../shared/components/forge/Slider";
import { Switch } from "../../../shared/components/forge/Switch";
import { TtsVoicePicker } from "./TtsVoicePicker";

const MAX_ROWS = 4;
const DEFAULT_WEIGHT = 50;
const WEIGHT_MIN = 1;
const WEIGHT_MAX = 100;

interface Props {
  modelId: string;
  voices: TtsVoice[];
  value: TimberWeight[];
  onChange: (next: TimberWeight[]) => void;
}

/**
 * 音色混合（minimax `supports_voice_mix`）：开关 + 最多 4 行（TtsVoicePicker
 * compact 触发按钮 + 权重滑杆 1-100 + 删行）。开启时调用方（TtsPromptForm）
 * 负责把主音色 picker disabled（上游要求 timber_weights 存在时置空 voice_id，
 * 见 minimax_speech.py builder 注释）。
 */
export function VoiceMixEditor({ modelId, voices, value, onChange }: Props) {
  const enabled = value.length > 0;
  const firstVoiceId = voices[0]?.voice_id ?? "";

  function toggle(next: boolean) {
    if (next) {
      onChange([{ voice_id: firstVoiceId, weight: DEFAULT_WEIGHT }]);
    } else {
      onChange([]);
    }
  }

  function addRow() {
    if (value.length >= MAX_ROWS) return;
    onChange([...value, { voice_id: firstVoiceId, weight: DEFAULT_WEIGHT }]);
  }

  function removeRow(idx: number) {
    onChange(value.filter((_, i) => i !== idx));
  }

  function updateRow(idx: number, patch: Partial<TimberWeight>) {
    onChange(value.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-fg">音色混合</p>
          <p className="mt-0.5 text-2xs leading-tight text-fg-subtle">
            开启后融合多个音色，主音色选择将不再生效
          </p>
        </div>
        <Switch checked={enabled} onCheckedChange={toggle} label="音色混合" />
      </div>

      {enabled && (
        <div className="flex flex-col gap-2.5">
          {value.map((row, idx) => (
            <div
              key={idx}
              className="flex flex-col gap-2 rounded-md border border-border/50 bg-surface-2/30 p-2.5"
            >
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <TtsVoicePicker
                    modelId={modelId}
                    voices={voices}
                    value={row.voice_id}
                    onChange={(voice_id) => updateRow(idx, { voice_id })}
                  />
                </div>
                <button
                  type="button"
                  aria-label="删除这一行"
                  onClick={() => removeRow(idx)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors duration-instant hover:bg-error/10 hover:text-error"
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                </button>
              </div>
              <Slider
                value={row.weight}
                min={WEIGHT_MIN}
                max={WEIGHT_MAX}
                step={1}
                label="权重"
                valueLabel={String(row.weight)}
                onValueChange={(weight) => updateRow(idx, { weight })}
              />
            </div>
          ))}
          {value.length < MAX_ROWS && (
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1.5 self-start rounded-full border border-dashed border-border/60 px-3 py-1.5 text-2xs text-fg-muted transition-colors duration-instant hover:border-ember-500/40 hover:bg-ember-500/[0.08] hover:text-ember-text"
            >
              <Plus size={11} strokeWidth={2} />
              添加音色（{value.length} / {MAX_ROWS}）
            </button>
          )}
        </div>
      )}
    </div>
  );
}
