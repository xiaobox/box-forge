import { useGenerationFormBase } from "../../../shared/hooks/useGenerationFormBase";
import type { Generation, ModelInfo } from "../../../lib/types";
import type { ImageParamsValue } from "../../../shared/generation-params/types";
import { buildImageRequest, imageRequestGuard } from "../../../shared/generation-requests";

interface Params {
  onCreated: (g: Generation) => void;
  initialPrompt: string;
  isGenerating: boolean;
  /** 复用历史 generation 时传入；hook 内部 fetch + reconcile + 一次性应用到表单 state。 */
  reuseFromGenerationId?: string;
  /** 每次用户显式触发「再次生成」时递增；同 id 重复点击也要重新回填。 */
  reuseRequestKey?: number;
  /** 作品归属项目；省略/无效时后端兜底落默认项目。 */
  selectedProjectId?: string | null;
}

const T2I_MODEL_FILTER = (m: ModelInfo) => m.kind === "text_to_image";

/**
 * t2i PromptForm 的状态 hook。100% 走 useGenerationFormBase；
 * t2i 独有逻辑：
 * 1. gpt-image-2 死亡组合 pre-validate (size=1024x1024 + quality=high 上游 600s timeout)（组装见 shared/generation-requests/image.ts）
 * 2. payload kind 锁死 "text_to_image" (base 不假定 kind,t2v 走 selectedModel.kind)
 * 3. GPT Image 2 / 2.5 透明背景提交时保证 PNG，覆盖历史复用等非 chip 路径（组装见 shared/generation-requests/image.ts）
 *
 * 详见 spec: 接口约定
 */
export function useT2IForm(p: Params) {
  const base = useGenerationFormBase({
    ...p,
    modelFilter: T2I_MODEL_FILTER,
    submitGuard: ({ modelId, params }) => imageRequestGuard(modelId, params),
    buildSubmitPayload: ({ prompt, params, inputAssetIds, selectedModel, seed }) =>
      buildImageRequest({ prompt, params, inputAssetIds, selectedModel, seed, selectedProjectId: p.selectedProjectId }),
  });

  const imageParamsValue: ImageParamsValue = { params: base.params, seed: base.seed };
  function setImageParamsValue(next: ImageParamsValue) {
    if (next.params !== base.params) base.setParams(next.params);
    if (next.seed !== base.seed) base.setSeed(next.seed);
  }

  return { ...base, imageParamsValue, setImageParamsValue };
}
