import type { ModelInfo } from "../../../lib/types";
import { isGptImageTransparent } from "../../../features/text-to-image/lib/modelPolicy";
import { isViduQ3Pro } from "../../../features/text-to-video/lib/modelPolicy";
import type { ParamRecord } from "../types";

/**
 * 模型相关的参数联动修正。纯函数；没有需要改的就返回原引用（effect 里 setState 可被跳过）。
 * 1. GPT Image 2 / 2.5 透明背景固定 PNG（判定同 text-to-image/lib/modelPolicy）
 * 2. Seedance 1.5：样片（draft）开时服务等级只能即时（上游互斥）
 * 3. Vidu q3-pro：声明了 audio 的模型强制开声（上游不可关）
 */
export function normalizeParams(model: ModelInfo | undefined, params: ParamRecord): ParamRecord {
  let next = params;
  if (isGptImageTransparent(model?.model_id, next) && next.output_format !== "png") {
    next = { ...next, output_format: "png" };
  }
  if (next.draft === true && next.service_tier === "flex") {
    next = { ...next, service_tier: "default" };
  }
  if (model?.supported_params?.audio !== undefined && isViduQ3Pro(next) && next.audio !== true) {
    next = { ...next, audio: true };
  }
  return next;
}
