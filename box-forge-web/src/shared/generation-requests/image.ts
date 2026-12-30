import { imageParamsError } from "../generation-params/lib/imagePolicy";
import type { ModelInfo } from "../../lib/types";
import type { SubmitPayloadOrError } from "../hooks/useGenerationFormBase";
import {
  GPT_IMAGE_2_DEATH_COMBO_MESSAGE,
  isGptImage2DeathCombo,
  normalizeGptImageParams,
} from "../../features/text-to-image/lib/modelPolicy";

export interface ImageRequestInput {
  prompt: string;
  params: Record<string, string | number | boolean>;
  inputAssetIds: (string | null)[];
  selectedModel: ModelInfo;
  seed: string;
  selectedProjectId?: string | null;
}

/** gpt-image-2 已知会失败的组合（1024x1024 + 高画质）：提交前拦下（生成页 submitGuard，画布运行前检查同源）。 */
export function imageRequestGuard(modelId: string | null, params: Record<string, unknown>): string | null {
  return isGptImage2DeathCombo(modelId, params) ? GPT_IMAGE_2_DEATH_COMBO_MESSAGE : null;
}

/** 图片生成请求组装（自 useT2IForm.buildSubmitPayload 原样挪来；后端 build_image_request 同语义）。 */
export function buildImageRequest({
  prompt,
  params,
  inputAssetIds,
  selectedModel,
  seed,
  selectedProjectId,
}: ImageRequestInput): SubmitPayloadOrError {
  const error = imageParamsError(selectedModel, params, inputAssetIds.some(Boolean));
  if (error) return error;
  const submitParams: Record<string, string | number | boolean> = { ...params };
  if (selectedModel.image_size_policy && submitParams.size === "auto") delete submitParams.size;
  if (selectedModel.image_size_policy && typeof submitParams.size === "string") submitParams.size = submitParams.size.replace("*", "x");
  if (selectedModel.supports_seed === true) {
    const s = seed.trim();
    if (s !== "") submitParams.seed = s;
  }
  return {
    kind: "text_to_image",
    model_id: selectedModel.model_id,
    prompt: prompt.trim(),
    params: normalizeGptImageParams(selectedModel.model_id, submitParams),
    input_asset_ids: inputAssetIds.filter((x): x is string => Boolean(x)),
    project_id: selectedProjectId ?? null,
  };
}
