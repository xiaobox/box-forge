import type { ModelInfo, TtsInfo } from "../../../lib/types";
import { ParamChipGroup, Slider, Switch, ToggleGroup } from "../../components/forge";
import { PronunciationDictEditor } from "../../../features/text-to-speech/components/PronunciationDictEditor";
import { VoiceMixEditor } from "../../../features/text-to-speech/components/VoiceMixEditor";
import { withParam } from "../lib/withParam";
import type { TimberWeight, VoiceParamsValue } from "../types";
import { NumberField } from "./NumberField";

interface Props {
  model: ModelInfo;
  tts: TtsInfo;
  value: VoiceParamsValue;
  onChange: (next: VoiceParamsValue) => void;
}

/** 语音「高级设置」里的字段（Fragment）。折叠卡片（展开按钮 + 展开状态）与内边距容器由页面提供。 */
export function VoiceAdvancedSection({ model, tts, value, onChange }: Props) {
  const setParam = (key: string, next: string | number | boolean) => onChange(withParam(value, key, next));

  return (
    <>
      {(tts.formats.length > 0 || tts.sample_rates.length > 0 || tts.bitrates.length > 0) && (
        <div className="flex flex-col gap-3">
          {tts.formats.length > 0 && (
            <ParamChipGroup
              name="format"
              options={tts.formats}
              value={String(value.params.format ?? tts.formats[0])}
              onChange={(v) => setParam("format", v)}
            />
          )}
          {tts.sample_rates.length > 0 && (
            <ParamChipGroup
              name="sample_rate"
              options={tts.sample_rates}
              value={Number(value.params.sample_rate ?? tts.sample_rates[0])}
              onChange={(v) => setParam("sample_rate", v)}
            />
          )}
          {tts.bitrates.length > 0 && String(value.params.format ?? "mp3") === "mp3" && (
            <ParamChipGroup
              name="bitrate"
              options={tts.bitrates}
              value={Number(value.params.bitrate ?? tts.bitrates[0])}
              onChange={(v) => setParam("bitrate", v)}
            />
          )}
        </div>
      )}

      {tts.supports_pronunciation_dict && (
        <div>
          <p className="mb-2 text-sm font-medium text-fg">多音字纠正</p>
          <PronunciationDictEditor
            value={value.pronunciationTones}
            onChange={(next) => onChange({ ...value, pronunciationTones: next })}
          />
        </div>
      )}

      {tts.supports_voice_mix && (
        <VoiceMixEditor
          modelId={model.model_id}
          voices={tts.voices}
          value={value.timberWeights}
          onChange={(next: TimberWeight[]) => onChange({ ...value, timberWeights: next })}
        />
      )}

      {tts.supports_voice_modify && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-fg">音色调制</p>
          <Slider
            label="音高微调"
            min={-100}
            max={100}
            step={1}
            value={Number(value.params.voice_modify_pitch ?? 0)}
            valueLabel={String(value.params.voice_modify_pitch ?? 0)}
            onValueChange={(v) => setParam("voice_modify_pitch", v)}
          />
          <Slider
            label="力度微调"
            min={-100}
            max={100}
            step={1}
            value={Number(value.params.voice_modify_intensity ?? 0)}
            valueLabel={String(value.params.voice_modify_intensity ?? 0)}
            onValueChange={(v) => setParam("voice_modify_intensity", v)}
          />
          <Slider
            label="音色微调"
            min={-100}
            max={100}
            step={1}
            value={Number(value.params.voice_modify_timbre ?? 0)}
            valueLabel={String(value.params.voice_modify_timbre ?? 0)}
            onValueChange={(v) => setParam("voice_modify_timbre", v)}
          />
          {tts.sound_effects.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium text-fg">声音效果器</p>
              <ToggleGroup
                value={String(value.params.voice_modify_sound_effects ?? "")}
                onValueChange={(v) => setParam("voice_modify_sound_effects", v)}
                options={[
                  { value: "", label: "无" },
                  ...tts.sound_effects.map((e) => ({
                    value: e.effect_id,
                    label: e.name,
                  })),
                ]}
                ariaLabel="声音效果器"
              />
            </div>
          )}
          <label className="flex items-center justify-between gap-3 rounded-md border border-border/50 bg-surface-2/30 p-2.5">
            <span className="text-sm text-fg">数字朗读优化</span>
            <Switch
              checked={Boolean(value.params.text_normalization)}
              onCheckedChange={(v) => setParam("text_normalization", v)}
              label="数字朗读优化"
            />
          </label>
        </div>
      )}

      {tts.supports_voice_clone && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-fg">IndexTTS 进阶参数</p>
          <Slider
            label="增益"
            min={0.1}
            max={10}
            step={0.1}
            value={Number(value.params.gain ?? 1)}
            valueLabel={Number(value.params.gain ?? 1).toFixed(1)}
            onValueChange={(v) => setParam("gain", v)}
          />
          <NumberField
            label="句间停顿"
            value={Number(value.params.interval_silence ?? 200)}
            onChange={(v) => setParam("interval_silence", v)}
            suffix="ms"
          />
          <NumberField
            label="切分阈值"
            value={Number(value.params.max_text_tokens_per_sentence ?? 120)}
            onChange={(v) => setParam("max_text_tokens_per_sentence", v)}
            suffix="字"
          />
        </div>
      )}
    </>
  );
}
