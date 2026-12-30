import type { ModelInfo } from "../api";
import { getViduStartEndPairError } from "../../image-to-video/lib/imageUploadLimits";
import type {
  AssetPairGuard,
  AssetSubmitGuard,
  ImageDimensionMeta,
} from "../../../shared/hooks/useGenerationFormBase";
import { isSora2I2V, isViduStartEnd } from "./modelPolicy";

/** t2v 专属的参考图校验，以 guard 形式注入 useGenerationFormBase——base 不再认识任何模型名。
 *  两条规则原先住在 base 里（t2i / tts 调用时恒为 no-op），搬出来后行为与文案逐字不变。 */

function parseSizeParam(value: unknown): { width: number; height: number } | null {
  if (typeof value !== "string") return null;
  const match = value.trim().toLowerCase().match(/^(\d+)\s*[x×]\s*(\d+)$/);
  if (!match) return null;
  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

/** Sora2 i2v：首槽参考图尺寸必须等于 size 参数（缺省 720×1280），否则上游拒收。 */
export const t2vAssetSubmitGuard: AssetSubmitGuard = ({ selectedModel, params, position, meta }) => {
  if (!isSora2I2V(selectedModel) || position !== 0) return null;
  const expected = parseSizeParam(params.size) ?? { width: 720, height: 1280 };
  const width = meta.width ?? null;
  const height = meta.height ?? null;
  if (width == null || height == null) return null;
  if (width === expected.width && height === expected.height) return null;
  return `Sora 2 参考图尺寸需要是 ${expected.width}×${expected.height}px（当前 ${width}×${height}px）。请先裁剪或缩放后再生成。`;
};

/** Vidu 首尾帧：两图尺寸配对。`applies` 限定只对该模型取 metadata，避免其它双槽模型多发请求。 */
export const t2vAssetPairGuard: AssetPairGuard = {
  applies: (model: ModelInfo | undefined) => isViduStartEnd(model),
  check: (first: ImageDimensionMeta, tail: ImageDimensionMeta) =>
    getViduStartEndPairError(first, tail),
};
