import { apiJson } from "../../lib/api";
import type { TtsVoicePreviewRequest, TtsVoicePreviewResult } from "../../lib/types";

// re-export from text-to-image —— 同一组 generation/sse/asset endpoints
export {
  createGeneration,
  getAssetDownloadUrl,
  getGeneration,
  listModels,
  modelsQueryKey,
} from "../text-to-image/api";
export { useGenerationSSE } from "../text-to-image/hooks/useGenerationSSE";
export type { Generation, ModelInfo } from "../../lib/types";

/**
 * 音色试听：固定短句 + 音色，POST /api/v1/tts/voice-preview（全局缓存 + 模型权限门，
 * 设计契约 §4）。与数字人模块的 previewTtsAudio（/api/v1/tts/preview，自定义文本）
 * 是两个不同端点——本端点不接受自定义文本，仅按 model_id + voice_id 复用缓存音频。
 */
export function fetchVoicePreview(
  modelId: string,
  voiceId: string,
): Promise<TtsVoicePreviewResult> {
  return apiJson<TtsVoicePreviewResult>("/api/v1/tts/voice-preview", {
    method: "POST",
    body: JSON.stringify({
      model_id: modelId,
      voice_id: voiceId,
    } satisfies TtsVoicePreviewRequest),
  });
}
