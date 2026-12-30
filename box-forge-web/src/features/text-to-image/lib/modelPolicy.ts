/** t2i 模型形态策略（单一来源，mirror text-to-video/lib/modelPolicy.ts 的范式）。 */

import type { ModelParamValue } from "../../../lib/types";

/** 死亡组合只属于 backend gpt-image-2（后端 gpt_image.GPT_IMAGE_2_DEATH_COMBO_IDS 镜像）；
 *  2.5 实测 1024×1024 + high 正常出图，不在此列。 */
const GPT_IMAGE_2_DEATH_COMBO_FAMILY: ReadonlySet<string> = new Set(["gpt-image-2", "gpt-image-2-edit"]);
/** 支持透明背景的 GPT Image 家族（后端 gpt_image.GPT_IMAGE_TRANSPARENT_IDS 镜像）。 */
const GPT_IMAGE_TRANSPARENT_FAMILY: ReadonlySet<string> = new Set([
  "gpt-image-2",
  "gpt-image-2-edit",
  "gpt-image-2.5-flare",
  "gpt-image-2.5-flare-edit",
  "gpt-image-2.5-sunburst",
  "gpt-image-2.5-sunburst-edit",
]);
export const GPT_IMAGE_2_DEATH_COMBO_SIZE = "1024x1024";
export const GPT_IMAGE_2_DEATH_COMBO_QUALITY = "high";
/** 提交拦截文案（后端 _guard_gpt_image_2_death_combo 也兜底，这里前端先拦）。 */
export const GPT_IMAGE_2_DEATH_COMBO_MESSAGE =
  "1024×1024 + 高画质这个组合不可用，请换一个分辨率或降一档画质";

/** 只覆盖死亡组合家族（gpt-image-2 / -edit）；2.5 两款不在此列，见上方注释。 */
export function isGptImage2DeathComboFamily(modelId: string | null | undefined): boolean {
  return modelId != null && GPT_IMAGE_2_DEATH_COMBO_FAMILY.has(modelId);
}

export function isGptImageTransparentFamily(modelId: string | null | undefined): boolean {
  return modelId != null && GPT_IMAGE_TRANSPARENT_FAMILY.has(modelId);
}

export function isGptImageTransparent(
  modelId: string | null | undefined,
  params: Record<string, unknown>,
): boolean {
  return isGptImageTransparentFamily(modelId) && params.background === "transparent";
}

/** GPT Image 2 / 2.5 的文生图与参考图编辑：透明背景固定 PNG。 */
export function normalizeGptImageParams(
  modelId: string | null | undefined,
  params: Record<string, ModelParamValue>,
): Record<string, ModelParamValue> {
  return isGptImageTransparent(modelId, params)
    ? { ...params, output_format: "png" }
    : params;
}

/** gpt-image-2 死亡组合：size=1024x1024 + quality=high 上游系统性 600s timeout
 *  （兼容性约束，0/3 成功、其它尺寸 23/24 成功）。 */
export function isGptImage2DeathCombo(
  modelId: string | null | undefined,
  params: Record<string, unknown>,
): boolean {
  return (
    isGptImage2DeathComboFamily(modelId) &&
    params.quality === GPT_IMAGE_2_DEATH_COMBO_QUALITY &&
    params.size === GPT_IMAGE_2_DEATH_COMBO_SIZE
  );
}
