import type { TtsInfo } from "../../../lib/types";
import { Input, Slider, ToggleGroup } from "../../components/forge";
import { InputAudioPicker } from "../../../features/image-to-video/components/InputAudioPicker";
import { EmotionPicker } from "../../../features/text-to-speech/components/EmotionPicker";
import { EmotionVectorPanel } from "../../../features/text-to-speech/components/EmotionVectorPanel";
import { applyEmoControlMethod } from "../lib/ttsVoice";
import { withParam } from "../lib/withParam";
import type { VoiceParamsValue } from "../types";
import { LanguageSelect } from "./LanguageSelect";
import { CLONE_AUDIO_ACCEPT, EMO_AUDIO_HELP, EMO_CONTROL_LABELS, EMOTION_ZH_MAP } from "./voiceCopy";

interface Props {
  tts: TtsInfo;
  value: VoiceParamsValue;
  onChange: (next: VoiceParamsValue) => void;
}

/** 语音「表现」段的字段（Fragment）。section、段落编号与外层容器由页面提供。 */
export function VoicePerformanceSection({ tts, value, onChange }: Props) {
  const setParam = (key: string, next: string | number | boolean) => onChange(withParam(value, key, next));
  const handleEmoControlChange = (v: string) => onChange(applyEmoControlMethod(value, Number(v)));
  const emoMethod = Number(value.params.emo_control_method ?? 0);

  return (
    <>
      {tts.speed_range && (
        <Slider
          label="语速"
          min={tts.speed_range[0]}
          max={tts.speed_range[1]}
          step={0.1}
          value={Number(value.params.speed ?? 1)}
          valueLabel={`${Number(value.params.speed ?? 1).toFixed(2)}x`}
          onValueChange={(v) => setParam("speed", v)}
        />
      )}
      {tts.vol_range && (
        <Slider
          label="音量"
          min={tts.vol_range[0]}
          max={tts.vol_range[1]}
          step={0.1}
          value={Number(value.params.vol ?? 1)}
          valueLabel={Number(value.params.vol ?? 1).toFixed(1)}
          onValueChange={(v) => setParam("vol", v)}
        />
      )}
      {tts.pitch_range && (
        <Slider
          label="语调"
          min={tts.pitch_range[0]}
          max={tts.pitch_range[1]}
          step={1}
          value={Number(value.params.pitch ?? 0)}
          valueLabel={String(value.params.pitch ?? 0)}
          onValueChange={(v) => setParam("pitch", v)}
        />
      )}

      {tts.emotions.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-fg-muted">情绪</p>
          <EmotionPicker
            emotions={tts.emotions}
            value={String(value.params.emotion ?? "")}
            onChange={(v) => setParam("emotion", v)}
            labelOf={(e) => EMOTION_ZH_MAP[e] ?? e}
          />
        </div>
      )}

      {tts.languages.length > 0 && (
        <LanguageSelect
          languages={tts.languages}
          value={String(value.params[tts.language_param] ?? "")}
          onChange={(v) => setParam(tts.language_param, v)}
        />
      )}

      {tts.supports_emotion_control && (
        <div className="rounded-md border border-border/60 bg-surface-2/30 p-3">
          <p className="mb-2 text-sm font-medium text-fg">情绪控制</p>
          <ToggleGroup
            fullWidth
            value={String(value.params.emo_control_method ?? 0)}
            onValueChange={handleEmoControlChange}
            options={[
              { value: "0", label: EMO_CONTROL_LABELS[0] },
              ...(value.voiceMode === "clone"
                ? [{ value: "1", label: EMO_CONTROL_LABELS[1] }]
                : []),
              { value: "2", label: EMO_CONTROL_LABELS[2] },
              { value: "3", label: EMO_CONTROL_LABELS[3] },
            ]}
            ariaLabel="情绪控制方式"
          />

          {emoMethod === 1 && (
            <div className="mt-3">
              <InputAudioPicker
                selectedAssetId={value.emoAssetId}
                onChange={(id) => onChange({ ...value, emoAssetId: id })}
                accept={CLONE_AUDIO_ACCEPT}
                helpText={EMO_AUDIO_HELP}
              />
            </div>
          )}

          {emoMethod === 2 && (
            <div className="mt-3">
              <EmotionVectorPanel
                value={value.emoVec}
                onChange={(next) => onChange({ ...value, emoVec: next })}
              />
            </div>
          )}

          {emoMethod === 3 && (
            <div className="mt-3">
              <Input
                value={String(value.params.emo_text ?? "")}
                onChange={(e) => setParam("emo_text", e.target.value)}
                placeholder="用一句话描述想要的情绪，如「又惊又喜」"
              />
            </div>
          )}

          {emoMethod !== 0 && (
            <div className="mt-3">
              <Slider
                label="情绪权重"
                min={0}
                max={1}
                step={0.05}
                value={Number(value.params.emo_weight ?? 1)}
                valueLabel={Number(value.params.emo_weight ?? 1).toFixed(2)}
                onValueChange={(v) => setParam("emo_weight", v)}
              />
            </div>
          )}
        </div>
      )}
    </>
  );
}
