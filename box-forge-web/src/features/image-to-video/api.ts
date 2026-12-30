import type { QueryClient } from "@tanstack/react-query";
import { captureAuthIdentity, isCurrentAuthIdentity } from "../auth/store";
import { fetchReferenceImageMetadata, referenceImageMetadataOptions } from "../../shared/hooks/referenceImageMetadata";
import { apiJson } from "../../lib/api";
import type { AssetVideoCandidate, AssetVideoCandidatesPage } from "../../lib/types";
import {
  type ImageInputConstraints,
  type ImageFileMetadata,
  validateImageFile,
  validateImageMetadata,
} from "./lib/imageUploadLimits";
import { getVideoDimensionError, type VideoInputConstraints } from "../../shared/generation-requests/videoDimensions";

export { getVideoDimensionError, type VideoInputConstraints };

export type { AssetVideoCandidate, AssetVideoCandidatesPage };

export interface ReferenceImageCandidate {
  asset_id: string;
  preview_url: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  width?: number | null;
  height?: number | null;
  created_at: string;
}

export interface ReferenceImageCandidatesPage {
  items: ReferenceImageCandidate[];
  next_cursor: string | null;
}

export interface GeneratedAudioCandidate {
  asset_id: string;
  download_url: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds?: number | null;
  prompt: string;
  model_id: string;
  created_at: string;
}

export interface GeneratedAudioCandidatesPage {
  items: GeneratedAudioCandidate[];
  next_cursor: string | null;
}

export interface AudioFileMetadata {
  durationSeconds: number;
}

export interface ReferenceVideoMetadata {
  width: number;
  height: number;
  duration_seconds: number;
  frame_rate: number;
}

/** Probe the stored original using the server's authoritative ffprobe cache. */
export function getReferenceVideoMetadata(assetId: string, signal?: AbortSignal): Promise<ReferenceVideoMetadata> {
  return apiJson<ReferenceVideoMetadata>(`/api/v1/assets/${encodeURIComponent(assetId)}/video-metadata`, {
    method: "POST",
    signal,
  });
}

export interface VideoFileMetadata {
  durationSeconds: number;
  width: number;
  height: number;
}

export interface ListReferenceImageCandidatesOptions {
  limit?: number;
  cursor?: string;
}

// 复用 t2i 的同名函数（generations / asset url / SSE hook）
export { getAssetDownloadUrl } from "../text-to-image/api";

export function listReferenceImageCandidates(
  opts: ListReferenceImageCandidatesOptions = {},
): Promise<ReferenceImageCandidatesPage> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit ?? 36));
  if (opts.cursor) params.set("cursor", opts.cursor);
  return apiJson<ReferenceImageCandidatesPage>(
    `/api/v1/assets/reference-candidates?${params.toString()}`,
  );
}

export function listGeneratedAudioCandidates(
  opts: ListReferenceImageCandidatesOptions = {},
): Promise<GeneratedAudioCandidatesPage> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit ?? 24));
  if (opts.cursor) params.set("cursor", opts.cursor);
  return apiJson<GeneratedAudioCandidatesPage>(
    `/api/v1/assets/audio-candidates?${params.toString()}`,
  );
}

/** 「从作品中选」视频候选（生成的视频作品）分页列表。InputVideoPicker 恒显示的入口
 *  用它——Kling-O3 / wan2.7-r2v 等参考视频槽同享（spec §5.2）。 */
export function listGeneratedVideoCandidates(
  opts: ListReferenceImageCandidatesOptions = {},
): Promise<AssetVideoCandidatesPage> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit ?? 24));
  if (opts.cursor) params.set("cursor", opts.cursor);
  return apiJson<AssetVideoCandidatesPage>(
    `/api/v1/assets/generated-video-candidates?${params.toString()}`,
  );
}

/**
 * 上传用途：画布上传节点传 canvas（服务端 MIME / 大小沿用各类规则，视频不套生成页参考视频的 3–10 秒）；
 * 不传即默认用途，请求体与之前逐字一致。
 */
export interface UploadOptions {
  purpose?: "canvas";
  queryClient?: QueryClient;
}

function purposeField({ purpose }: UploadOptions): { purpose?: "canvas" } {
  return purpose ? { purpose } : {};
}

/** 上传一张本地图作为 i2v 输入。两步：拿预签名 URL → PUT 文件。 */
export async function uploadInputAsset(
  file: File,
  opts: ImageInputConstraints = {},
  uploadOptions: UploadOptions = {},
): Promise<{ asset_id: string }> {
  const [upload] = await prepareInputImageUploads([{file, constraints: opts}], uploadOptions);
  return upload();
}

/** Validate the whole selection before the first upload. Each closure retains the original File and its one local probe. */
export async function prepareInputImageUploads(
  files: readonly {file: File; constraints?: ImageInputConstraints}[],
  uploadOptions: UploadOptions = {},
): Promise<Array<() => Promise<{asset_id: string}>>> {
  const identity = captureAuthIdentity();
  const prepared: Array<{file: File; constraints: ImageInputConstraints; meta: ImageFileMetadata}> = [];
  for (const {file, constraints = {}} of files) {
    prepared.push({file, constraints, meta: await validateImageFile(file, constraints)});
  }
  return prepared.map(({file, constraints, meta}) => () => uploadValidatedInputAsset(file, constraints, meta, uploadOptions, identity));
}

async function uploadValidatedInputAsset(
  file: File,
  opts: ImageInputConstraints,
  meta: ImageFileMetadata,
  uploadOptions: UploadOptions,
  identity: ReturnType<typeof captureAuthIdentity>,
): Promise<{asset_id: string}> {
  const upload = await apiJson<{
    asset_id: string;
    upload_url: string;
    storage_key: string;
    expires_in: number;
  }>("/api/v1/assets/upload-url", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mime_type: meta.mimeType,
      size_bytes: file.size,
      width: meta.width,
      height: meta.height,
      ...purposeField(uploadOptions),
    }),
  });
  const putRes = await fetch(upload.upload_url, {
    method: "PUT",
    headers: { "Content-Type": meta.mimeType },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`upload failed: ${putRes.status}`);
  }
  if (meta.mimeType === "image/tiff") {
    const options = referenceImageMetadataOptions(upload.asset_id, identity);
    const authoritative = uploadOptions.queryClient
      ? await uploadOptions.queryClient.fetchQuery(options)
      : await fetchReferenceImageMetadata(upload.asset_id, identity, new AbortController().signal);
    const error = validateImageMetadata({ mimeType: authoritative.mime_type, sizeBytes: authoritative.size_bytes, width: authoritative.width, height: authoritative.height }, opts);
    if (error) throw new Error(error);
    if (!isCurrentAuthIdentity(identity)) throw new Error("登录状态已变化");
  }
  return { asset_id: upload.asset_id };
}

const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/quicktime"]);
const MAX_VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MiB（与后端 ALLOWED_VIDEO 上限对齐）
const MIN_VIDEO_REFERENCE_SECONDS = 3;
const MAX_VIDEO_REFERENCE_SECONDS = 10;
const ALLOWED_AUDIO_MIMES = new Set([
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/x-m4a",
  "audio/mp4",
  "audio/aac",
  "audio/ogg",
  "audio/x-ms-wma",
]);
const MAX_AUDIO_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MiB（Vidu/LipSync 上游限制）

function formatSeconds(seconds: number): string {
  return `${seconds.toFixed(1)} 秒`;
}

async function readLocalVideoMetadata(file: File): Promise<VideoFileMetadata | null> {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return null;
  }

  return await new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const timeout = window.setTimeout(() => finish(null), 3000);

    function finish(value: VideoFileMetadata | null) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      video.onloadedmetadata = null;
      video.onerror = null;
      // 去掉地址后要再 load 一次才会中止读取；不然浏览器还在读已释放的本地地址，控制台报 ERR_FILE_NOT_FOUND
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    }

    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      const width = video.videoWidth;
      const height = video.videoHeight;
      finish(
        Number.isFinite(duration) &&
          duration > 0 &&
          Number.isFinite(width) &&
          width > 0 &&
          Number.isFinite(height) &&
          height > 0
          ? { durationSeconds: duration, width, height }
          : null,
      );
    };
    video.onerror = () => finish(null);
    video.src = url;
    video.load();
  });
}

/** 上传一段本地视频作为参考视频。spec 2026-05-20-kling-omni-video-reference §5.5。
 *
 * 浏览器拿到的 File.type 对 .mov 通常是 "video/quicktime"，对 .mp4 是 "video/mp4"。
 * 后端校 mime（kind=video → ALLOWED_VIDEO_MIMES）；前端 last-mile 也校一份避免无效
 * 上传跑空到 PUT 才报错。文件大小上限 200MB 是上游 Kling-O3 协议约束。
 * 画布上传节点传 `purpose: "canvas"`：前后端都不套参考视频的 3–10 秒（合不合适运行前按模型检查）。
 */
export async function uploadInputVideoAsset(
  file: File,
  constraints: VideoInputConstraints = {},
  uploadOptions: UploadOptions = {},
): Promise<{ asset_id: string }> {
  const checkReferenceDuration = uploadOptions.purpose !== "canvas";
  const mime = file.type;
  if (!ALLOWED_VIDEO_MIMES.has(mime)) {
    throw new Error(`目前只支持 MP4 / MOV（当前 ${mime || "未知格式"}）`);
  }
  if (file.size <= 0 || file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error(
      `视频大小须 ≤ 200 MB（当前 ${(file.size / 1024 / 1024).toFixed(1)} MB）`,
    );
  }
  const metadata = await readLocalVideoMetadata(file);
  if (metadata === null) {
    throw new Error("无法读取视频时长或尺寸，请换一个 MP4 / MOV 文件");
  }
  const { durationSeconds, width, height } = metadata;
  if (
    checkReferenceDuration &&
    (durationSeconds < MIN_VIDEO_REFERENCE_SECONDS ||
      durationSeconds > MAX_VIDEO_REFERENCE_SECONDS)
  ) {
    throw new Error(
      `参考视频必须在 3-10 秒之间（当前 ${formatSeconds(durationSeconds)}）`,
    );
  }
  const dimensionError = getVideoDimensionError(width, height, constraints);
  if (dimensionError) throw new Error(dimensionError);
  const body: Record<string, unknown> = {
    filename: file.name,
    mime_type: mime,
    size_bytes: file.size,
    kind: "video",
    duration_seconds: durationSeconds,
    width,
    height,
    ...purposeField(uploadOptions),
  };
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

function _detectAudioMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "wav") return "audio/wav";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "wma") return "audio/x-ms-wma";
  if (ext === "m4a") return "audio/x-m4a";
  if (ext === "aac") return "audio/aac";
  if (ext === "ogg") return "audio/ogg";
  return "";
}

/** 读取本地音频时长。picker 与上传 API 共用同一份结果，避免同一文件解码两次 metadata。 */
export async function readAudioFileMetadata(file: File): Promise<AudioFileMetadata> {
  if (
    typeof Audio === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new Error("无法读取音频时长");
  }

  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const timeout = globalThis.setTimeout(() => finish(null), 3000);

    function finish(durationSeconds: number | null) {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      if (durationSeconds === null) {
        reject(new Error("无法读取音频时长"));
      } else {
        resolve({ durationSeconds });
      }
    }

    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}

/** 上传一段本地音频作为 Vidu/LipSync 音频驱动输入。 */
export async function uploadInputAudioAsset(
  file: File,
  metadata?: AudioFileMetadata,
  uploadOptions: UploadOptions = {},
): Promise<{ asset_id: string }> {
  const mime = _detectAudioMime(file);
  if (!ALLOWED_AUDIO_MIMES.has(mime)) {
    throw new Error(`目前只支持 WAV / MP3 / WMA / M4A / AAC / OGG（当前 ${mime || "未知格式"}）`);
  }
  if (file.size <= 0 || file.size > MAX_AUDIO_UPLOAD_BYTES) {
    throw new Error(
      `音频大小须 ≤ 100 MB（当前 ${(file.size / 1024 / 1024).toFixed(1)} MB）`,
    );
  }
  const { durationSeconds } = metadata ?? (await readAudioFileMetadata(file));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("无法读取音频时长");
  }
  const upload = await apiJson<{
    asset_id: string;
    upload_url: string;
    storage_key: string;
    expires_in: number;
  }>("/api/v1/assets/upload-url", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mime_type: mime,
      size_bytes: file.size,
      kind: "audio",
      duration_seconds: durationSeconds,
      ...purposeField(uploadOptions),
    }),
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
