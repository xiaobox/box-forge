import { ParamChipGroup } from "../../components/forge";
import { invalidParamKeys, paramChipState } from "../lib/paramValidity";
import { setVideoParam } from "../lib/videoParamUpdate";
import type { VideoParamsProps } from "./VideoParamChips";

/** Kling 参考视频的「参考类型 / 保留原声」：只在已绑定视频且模型声明了 refer_type 时出现（spec §6.2）。
 *  画布（scope="canvas"）只留「保留原声」：参考视频在画布里恒按参考用（refer_type 由画布写回时固定为 feature，D7）。 */
export function VideoReferenceToggles({ model, value, onChange, variant, scope = "page" }: VideoParamsProps) {
  const referType = model.supported_params.refer_type;
  if (!value.videoAssetId || !referType) return null;
  const keepSound = model.supported_params.keep_original_sound;
  const compact = variant === "compact";
  const invalidKeys = compact ? invalidParamKeys(model, value.params) : [];
  const referChip = paramChipState(value.params, "refer_type", invalidKeys, "feature");
  const soundChip = paramChipState(value.params, "keep_original_sound", invalidKeys, "no");
  return (
    <div
      className={compact ? "flex flex-col gap-3" : "mt-3 flex flex-col gap-3"}
      data-params-variant={compact ? "compact" : undefined}
    >
      {scope !== "canvas" && (
        <ParamChipGroup
          name="refer_type"
          options={referType}
          value={referChip.value}
          invalid={referChip.invalid}
          onChange={(v) => onChange(setVideoParam(model, value, "refer_type", v))}
          variant={variant}
        />
      )}
      {keepSound && (
        <ParamChipGroup
          name="keep_original_sound"
          options={keepSound}
          value={soundChip.value}
          invalid={soundChip.invalid}
          onChange={(v) => onChange(setVideoParam(model, value, "keep_original_sound", v))}
          variant={variant}
        />
      )}
    </div>
  );
}
