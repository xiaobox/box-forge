import { useId } from "react";
import type { ModelInfo, TtsInfo } from "../../../lib/types";
import { Input, Slider } from "../../components/forge";
import { EmotionPicker } from "../../../features/text-to-speech/components/EmotionPicker";
import { TtsVoicePicker } from "../../../features/text-to-speech/components/TtsVoicePicker";
import { applyEmoTextRequirement, applyVoiceMode, speedStep } from "../lib/ttsVoice";
import { withParam } from "../lib/withParam";
import type { ParamsVariant, VoiceParamsValue } from "../types";
import { LanguageSelect } from "./LanguageSelect";
import { EMOTION_ZH_MAP } from "./voiceCopy";

interface Props {
  model: ModelInfo;
  tts: TtsInfo;
  value: VoiceParamsValue;
  onChange: (next: VoiceParamsValue) => void;
  variant: ParamsVariant;
}

/**
 * 画布语音节点的参数（spec §6.3）：音色（有内置音色时）→ 声音要求（MiniMax 情绪选项 /
 * IndexTTS 文字描述 / 千问不显示）→ 语速（模型声明了语速范围时）→ 语言（模型声明了语言时）。
 * 不出现克隆、参考音频、情绪向量、音量、语调、高级设置——画布节点只留最常用的一层。
 * 画布没有参考音频入口：传入的若是克隆态，先收成内置音色态（base），显示与每次改动都基于 base。
 */
export function VoiceCanvasFields({ model, tts, value, onChange, variant }: Props) {
  const emoTextId = useId();
  const base = value.voiceMode === "preset" ? value : applyVoiceMode(model, value, "preset");
  const compact = variant === "compact";
  const labelClass = compact ? "text-xs font-medium text-fg-muted" : "text-sm font-medium text-fg";
  const speed = Number(base.params.speed ?? 1);

  return (
    <div
      className={compact ? "flex flex-col gap-3" : "flex flex-col gap-4"}
      data-params-variant={variant}
      data-params-scope="canvas"
    >
      {tts.voices.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className={labelClass}>音色</p>
          <TtsVoicePicker
            modelId={model.model_id}
            voices={tts.voices}
            value={String(base.params.voice ?? "")}
            onChange={(v) => onChange(withParam(base, "voice", v))}
            variant={compact ? "compact" : "page"}
          />
        </div>
      )}

      {tts.emotions.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className={labelClass}>声音要求</p>
          <EmotionPicker
            emotions={tts.emotions}
            value={String(base.params.emotion ?? "")}
            onChange={(v) => onChange(withParam(base, "emotion", v))}
            labelOf={(e) => EMOTION_ZH_MAP[e] ?? e}
            compact={compact}
            allowClear
          />
        </div>
      ) : tts.supports_emotion_control ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={emoTextId} className={labelClass}>
            声音要求
          </label>
          <Input
            id={emoTextId}
            dense={compact}
            value={String(base.params.emo_text ?? "")}
            onChange={(e) => onChange(applyEmoTextRequirement(base, e.target.value))}
            placeholder="用一句话描述想要的情绪，如「又惊又喜」"
          />
          <p className="text-2xs text-fg-subtle">只控制语气，不会被念出来</p>
        </div>
      ) : null}

      {tts.speed_range && (
        <Slider
          label="语速"
          min={tts.speed_range[0]}
          max={tts.speed_range[1]}
          step={speedStep(tts.speed_range)}
          value={speed}
          valueLabel={`${speed.toFixed(2)}x`}
          onValueChange={(v) => onChange(withParam(base, "speed", v))}
          compact={compact}
        />
      )}

      {tts.languages.length > 0 && (
        <LanguageSelect
          languages={tts.languages}
          value={String(base.params[tts.language_param] ?? "")}
          onChange={(v) => onChange(withParam(base, tts.language_param, v))}
          variant={variant}
        />
      )}
    </div>
  );
}
