import { TRANSPARENT_BACKGROUND_HINT } from "../../../data/paramLabels";
import type { ModelParamValue } from "../../../lib/types";
import type { DisabledChipOption } from "../../components/forge/ParamChipGroup";
import {
  isGptImage2DeathComboFamily,
  isGptImageTransparent,
} from "../../../features/text-to-image/lib/modelPolicy";
import { isViduQ3Pro } from "../../../features/text-to-video/lib/modelPolicy";

/**
 * Param-value combos the upstream model will reject or hang on.
 * 跟后端 _guard_gpt_image_2_death_combo 同源(2026-05-22 prod 实测 0/3 通过率)。
 * 上游修复后两端同步删除。
 */
export function disabledOptionsForT2I(
  paramKey: string,
  modelId: string | null,
  currentParams: Record<string, ModelParamValue>,
): ReadonlyArray<DisabledChipOption> | undefined {
  if (paramKey === "output_format" && isGptImageTransparent(modelId, currentParams)) {
    return [{ value: "jpeg", reason: TRANSPARENT_BACKGROUND_HINT }];
  }
  if (paramKey !== "size") return undefined;
  if (!isGptImage2DeathComboFamily(modelId)) return undefined;
  if (currentParams.quality !== "high") return undefined;
  return [
    {
      value: "1024x1024",
      reason: "1024×1024 + 高画质这个组合容易超时、几乎出不来图，请换一个分辨率",
    },
  ];
}

/** Vidu q3-pro 上游强制 audio=true 不可关；锁住「关闭」让用户知道为什么改不了（normalizeParams 同步把状态强成 true）。 */
export function disabledOptionsForVideo(
  paramKey: string,
  params: Record<string, unknown>,
): ReadonlyArray<DisabledChipOption> | undefined {
  if (paramKey === "audio" && isViduQ3Pro(params)) {
    return [{ value: false, reason: "viduq3-pro 自带音视频，不可关闭" }];
  }
  return undefined;
}
