import type { ModelParamValue } from "../../../lib/types";
import { ParamChipGroup, SeedInput, VoiceSelect } from "../../components/forge";
import {
  deriveT2VModelPolicy,
  isGenericParamChipHidden,
  showsViduVoiceSelect,
} from "../../../features/text-to-video/lib/modelPolicy";
import { disabledOptionsForVideo } from "../lib/disabledOptions";
import { invalidParamKeys, paramChipState } from "../lib/paramValidity";
import { setVideoParam } from "../lib/videoParamUpdate";
import type { ParamsComponentProps, VideoParamsValue } from "../types";

export type VideoParamsProps = ParamsComponentProps<VideoParamsValue> & {
  /** canvas = 画布就近浮层：「参考类型」不出现（画布的视频编辑是单独的输入模式，D7）。 */
  scope?: "page" | "canvas";
};

/** 视频生成页「参数」段：通用 chip（隐藏规则与 buildVideoRequest 同源）+ Vidu 音色 + 对口型音色 + 随机种子。
 *  改参数时先过 normalizeParams：onChange 交出去的就是联动修正后的完整值（Seedance 样片只能即时、
 *  q3-pro 强制开声）。生成页 hook 的同名 effect 此时变成空操作；画布没有那个 effect，靠这里保证不出矛盾态。 */
export function VideoParamChips({ model, value, onChange, variant }: VideoParamsProps) {
  const { params, videoAssetId } = value;
  const policy = deriveT2VModelPolicy({ selectedModel: model, params, videoAssetId });
  const setParam = (key: string, next: ModelParamValue) => onChange(setVideoParam(model, value, key, next));
  const invalidKeys = variant === "compact" ? invalidParamKeys(model, params) : [];
  const body = (
    <>
      {Object.entries(model.supported_params)
        .filter(([k]) => !isGenericParamChipHidden(k, policy, videoAssetId))
        .map(([k, opts]) => {
          const chip = paramChipState(params, k, invalidKeys, opts[0]);
          return (
            <ParamChipGroup
              key={k}
              name={k}
              options={opts}
              value={chip.value}
              invalid={chip.invalid}
              onChange={(v) => setParam(k, v)}
              disabledOptions={disabledOptionsForVideo(k, params)}
              variant={variant}
            />
          );
        })}
      {showsViduVoiceSelect(model, params) && (
        <VoiceSelect
          value={(params.voice_id as string | undefined) ?? ""}
          onChange={(v) => setParam("voice_id", v)}
          variant={variant}
        />
      )}
      {policy.isLipSync && !policy.isLipSyncAudioMode && (
        <VoiceSelect
          value={(params.voice_id as string | undefined) ?? ""}
          onChange={(v) => setParam("voice_id", v)}
          required
          variant={variant}
        />
      )}
      {model.supports_seed === true && (
        <SeedInput
          value={value.seed}
          onChange={(seed) => onChange({ ...value, seed })}
          min={model.seed_min}
          max={model.seed_max}
          variant={variant}
        />
      )}
    </>
  );
  if (variant === "compact") {
    return (
      <div className="flex flex-col gap-3" data-params-variant="compact">
        {body}
      </div>
    );
  }
  return body;
}
