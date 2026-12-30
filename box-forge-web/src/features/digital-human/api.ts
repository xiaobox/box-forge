import { apiJson } from "../../lib/api";
import {
  formatImageBytes,
  type ImageInputConstraints,
} from "../image-to-video/lib/imageUploadLimits";
import {
  readAudioFileMetadata,
  type AudioFileMetadata,
} from "../image-to-video/api";
import type { TtsPreviewRequest, TtsPreviewResult } from "../../lib/types";

// 数字人复用现有 generation / asset / SSE 端点（同 t2v re-export 范式）。
export {
  createGeneration,
  getAssetDownloadUrl,
  getGeneration,
  listModels,
  modelsQueryKey,
} from "../text-to-image/api";
export {
  uploadInputAsset,
  uploadInputAudioAsset,
} from "../image-to-video/api";
export { useGenerationSSE } from "../text-to-image/hooks/useGenerationSSE";
export type { Generation, ModelInfo } from "../../lib/types";

export const AVATAR_IMAGE_INPUT_CONSTRAINTS = {
  maxBytes: 10 * 1024 * 1024,
  maxBytesSource: "model",
  allowedMimeTypes: ["image/jpeg", "image/png"],
  minWidth: 300,
  minHeight: 300,
  minAspectRatio: 1 / 2.5,
  maxAspectRatio: 2.5,
} satisfies ImageInputConstraints;
export const AVATAR_IMAGE_ACCEPT = "image/jpeg,image/png,.jpg,.jpeg,.png";
export const AVATAR_AUDIO_ALLOWED_MIME_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/x-m4a",
  "audio/mp4",
  "audio/aac",
] as const;
export const AVATAR_AUDIO_ACCEPT =
  "audio/wav,audio/x-wav,audio/mpeg,audio/mp3,audio/x-m4a,audio/mp4,audio/aac,.wav,.mp3,.m4a,.aac";
export const AVATAR_AUDIO_INPUT_CONSTRAINTS = {
  allowedMimeTypes: AVATAR_AUDIO_ALLOWED_MIME_TYPES,
  maxBytes: 5 * 1024 * 1024,
  minDurationSeconds: 2,
  maxDurationSeconds: 300,
} as const;

const AVATAR_IMAGE_MIMES = new Set(AVATAR_IMAGE_INPUT_CONSTRAINTS.allowedMimeTypes);
const AVATAR_AUDIO_MIMES: ReadonlySet<string> = new Set(AVATAR_AUDIO_ALLOWED_MIME_TYPES);
const MAX_AVATAR_AUDIO_BYTES = AVATAR_AUDIO_INPUT_CONSTRAINTS.maxBytes;
const MIN_AVATAR_AUDIO_SECONDS = AVATAR_AUDIO_INPUT_CONSTRAINTS.minDurationSeconds;
const MAX_AVATAR_AUDIO_SECONDS = AVATAR_AUDIO_INPUT_CONSTRAINTS.maxDurationSeconds;

function detectAvatarImageMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  return "";
}

function detectAvatarAudioMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "wav") return "audio/wav";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "m4a") return "audio/x-m4a";
  if (ext === "aac") return "audio/aac";
  return "";
}

async function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  if ("createImageBitmap" in globalThis) {
    const bitmap = await createImageBitmap(file);
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dimensions;
  }

  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("无法读取图片尺寸"));
    };
    img.src = url;
  });
}

async function putUploadedAsset(
  file: File,
  mime: string,
  body: Record<string, unknown>,
): Promise<{ asset_id: string }> {
  const upload = await apiJson<{
    asset_id: string;
    upload_url: string;
    storage_key: string;
    expires_in: number;
  }>("/api/v1/assets/upload-url", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const putRes = await fetch(upload.upload_url, {
    method: "PUT",
    headers: { "Content-Type": mime },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`upload failed: ${putRes.status}`);
  }
  return { asset_id: upload.asset_id };
}

/** 上传可灵数字人形象图。官方 Avatar image2video: JPG/JPEG/PNG, ≤10MB, ≥300px, ratio 1:2.5~2.5:1。 */
export async function uploadAvatarImageAsset(
  file: File,
): Promise<{ asset_id: string }> {
  const mime = detectAvatarImageMime(file);
  if (!AVATAR_IMAGE_MIMES.has(mime)) {
    throw new Error(`数字人形象图只支持 JPG / JPEG / PNG（当前 ${mime || "未知格式"}）`);
  }
  if (file.size <= 0 || file.size > AVATAR_IMAGE_INPUT_CONSTRAINTS.maxBytes) {
    throw new Error(
      `数字人形象图须 ≤ ${formatImageBytes(AVATAR_IMAGE_INPUT_CONSTRAINTS.maxBytes)}（当前 ${formatImageBytes(file.size)}）`,
    );
  }

  const { width, height } = await readImageDimensions(file);
  if (
    width < AVATAR_IMAGE_INPUT_CONSTRAINTS.minWidth ||
    height < AVATAR_IMAGE_INPUT_CONSTRAINTS.minHeight
  ) {
    throw new Error("数字人形象图宽高都需要 ≥ 300px");
  }
  const ratio = width / height;
  if (
    ratio < AVATAR_IMAGE_INPUT_CONSTRAINTS.minAspectRatio ||
    ratio > AVATAR_IMAGE_INPUT_CONSTRAINTS.maxAspectRatio
  ) {
    throw new Error("数字人形象图比例需要在 1:2.5 到 2.5:1 之间");
  }

  return putUploadedAsset(file, mime, {
    filename: file.name,
    mime_type: mime,
    size_bytes: file.size,
    kind: "image",
    purpose: "avatar_image",
    width,
    height,
  });
}

/** 上传可灵数字人 sound_file。官方 Avatar image2video: MP3/WAV/M4A/AAC, ≤5MB, duration 2~300s。 */
export async function uploadAvatarAudioAsset(
  file: File,
  metadata?: AudioFileMetadata,
): Promise<{ asset_id: string }> {
  const mime = detectAvatarAudioMime(file);
  if (!AVATAR_AUDIO_MIMES.has(mime)) {
    throw new Error(`数字人音频只支持 WAV / MP3 / M4A / AAC（当前 ${mime || "未知格式"}）`);
  }
  if (file.size <= 0 || file.size > MAX_AVATAR_AUDIO_BYTES) {
    throw new Error(
      `数字人音频须 ≤ 5 MB（当前 ${(file.size / 1024 / 1024).toFixed(1)} MB）`,
    );
  }
  const duration = (metadata ?? (await readAudioFileMetadata(file))).durationSeconds;
  if (!Number.isFinite(duration)) {
    throw new Error("无法读取音频时长");
  }
  if (duration < MIN_AVATAR_AUDIO_SECONDS || duration > MAX_AVATAR_AUDIO_SECONDS) {
    throw new Error("数字人音频时长需要在 2-300 秒之间");
  }

  return putUploadedAsset(file, mime, {
    filename: file.name,
    mime_type: mime,
    size_bytes: file.size,
    kind: "audio",
    purpose: "avatar_audio",
    duration_seconds: duration,
  });
}

export function previewTtsAudio(req: TtsPreviewRequest): Promise<TtsPreviewResult> {
  return apiJson<TtsPreviewResult>("/api/v1/tts/preview", {
    method: "POST",
    body: JSON.stringify(req),
  });
}
