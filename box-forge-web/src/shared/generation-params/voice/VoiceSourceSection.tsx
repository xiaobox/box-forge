import type { ModelInfo, TtsInfo } from "../../../lib/types";
import { ToggleGroup } from "../../components/forge";
import { InputAudioPicker } from "../../../features/image-to-video/components/InputAudioPicker";
import { TtsVoicePicker } from "../../../features/text-to-speech/components/TtsVoicePicker";
import { applyVoiceMode } from "../lib/ttsVoice";
import { withParam } from "../lib/withParam";
import type { VoiceParamsValue } from "../types";
import { CLONE_AUDIO_ACCEPT, CLONE_AUDIO_HELP } from "./voiceCopy";

interface Props {
  model: ModelInfo;
  tts: TtsInfo;
  value: VoiceParamsValue;
  onChange: (next: VoiceParamsValue) => void;
}

/** 语音「音色」段的字段（Fragment）。section、段落编号与外层容器由页面提供。 */
export function VoiceSourceSection({ model, tts, value, onChange }: Props) {
  return (
    <>
      {tts.supports_voice_clone && (
        <ToggleGroup
          fullWidth
          value={value.voiceMode}
          onValueChange={(mode) => onChange(applyVoiceMode(model, value, mode))}
          options={[
            { value: "preset", label: "内置音色" },
            { value: "clone", label: "克隆我的声音" },
          ]}
          ariaLabel="音色来源"
        />
      )}

      {value.voiceMode === "clone" ? (
        <InputAudioPicker
          selectedAssetId={value.speakerAssetId}
          onChange={(id) => onChange({ ...value, speakerAssetId: id })}
          accept={CLONE_AUDIO_ACCEPT}
          helpText={CLONE_AUDIO_HELP}
        />
      ) : (
        <>
          <TtsVoicePicker
            modelId={model.model_id}
            voices={tts.voices}
            value={String(value.params.voice ?? "")}
            onChange={(v) => onChange(withParam(value, "voice", v))}
            disabled={value.timberWeights.length > 0}
          />
          {value.timberWeights.length > 0 && (
            <p className="text-2xs text-fg-subtle">
              已开启音色混合，主音色选择暂不生效（见下方「高级设置」调整混合比例）
            </p>
          )}
        </>
      )}
    </>
  );
}
