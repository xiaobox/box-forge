import type { QueryClient } from "@tanstack/react-query";
import { uploadInputAsset, uploadInputAudioAsset, uploadInputVideoAsset } from "../../image-to-video/api";

export type UploadMedia = "image" | "video" | "audio";

export const UPLOAD_FAILED = "上传没有完成，请重试";

/** 与服务端上传白名单一致（box-forge-api asset_service ALLOWED_IMAGE / VIDEO / AUDIO_MIMES）。 */
export const CANVAS_IMAGE_MIMES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/bmp", "image/gif", "image/tiff"];
const CANVAS_MIMES: Record<UploadMedia, ReadonlySet<string>> = {
  image: new Set(CANVAS_IMAGE_MIMES),
  video: new Set(["video/mp4", "video/quicktime"]),
  audio: new Set([
    "audio/wav",
    "audio/x-wav",
    "audio/mpeg",
    "audio/mp3",
    "audio/x-m4a",
    "audio/mp4",
    "audio/aac",
    "audio/ogg",
    "audio/x-ms-wma",
  ]),
};
/** 浏览器没给类型时（少数系统 / 拖拽来源）按扩展名认。 */
const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  bmp: "image/bmp",
  gif: "image/gif",
  tif: "image/tiff",
  tiff: "image/tiff",
  mp4: "video/mp4",
  mov: "video/quicktime",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/x-m4a",
  aac: "audio/aac",
  ogg: "audio/ogg",
  wma: "audio/x-ms-wma",
};
const SUPPORTED_LABEL: Record<UploadMedia, string> = {
  image: "PNG、JPG、WebP、BMP、GIF 或 TIFF",
  video: "MP4 或 MOV",
  audio: "MP3、WAV、M4A、AAC、OGG 或 WMA",
};
const MEDIA_WORD: Record<UploadMedia, string> = { image: "图片", video: "视频", audio: "音频" };
const EXTENSIONS_OF = (media: UploadMedia) =>
  Object.entries(MIME_BY_EXTENSION)
    .filter(([, mime]) => CANVAS_MIMES[media].has(mime))
    .map(([ext]) => `.${ext}`);

function acceptOf(media: UploadMedia): string {
  return [...CANVAS_MIMES[media], ...EXTENSIONS_OF(media)].join(",");
}

/** 上传节点的文件选择：新建时三类都收，替换时只收同类（上传节点换类型要新建）。只列服务端收的格式。 */
export const UPLOAD_ACCEPT: Record<UploadMedia | "any", string> = {
  any: [acceptOf("image"), acceptOf("video"), acceptOf("audio")].join(","),
  image: acceptOf("image"),
  video: acceptOf("video"),
  audio: acceptOf("audio"),
};

function effectiveMime(file: File): string {
  if (file.type) return file.type;
  return MIME_BY_EXTENSION[file.name.toLowerCase().split(".").pop() ?? ""] ?? "";
}

/** 按与服务端一致的白名单认文件：不支持的格式（HEIC、WebM、FLAC…）返回 null，在建节点前就挡掉。 */
export function mediaOfFile(file: File): UploadMedia | null {
  const mime = effectiveMime(file);
  return (Object.keys(CANVAS_MIMES) as UploadMedia[]).find((media) => CANVAS_MIMES[media].has(mime)) ?? null;
}

/** mediaOfFile 为 null 时给用户的一句：这类文件支持哪些格式。 */
export function unsupportedReason(file: File): string {
  const family = (Object.keys(MEDIA_WORD) as UploadMedia[]).find((media) => file.type.startsWith(`${media}/`));
  if (!family) return `「${file.name}」不是图片、视频或音频文件`;
  return `「${file.name}」这种${MEDIA_WORD[family]}格式不支持，请用 ${SUPPORTED_LABEL[family]}`;
}

const CANVAS_UPLOAD = { purpose: "canvas" } as const;
const HAS_CHINESE = /[\u4e00-\u9fff]/;
/** 服务端拒绝上传时的英文原因 → 用户能照着做的一句。 */
const SERVER_REASONS: ReadonlyArray<[RegExp, string]> = [
  [/^unsupported mime type/, "不支持这种文件格式，换一个文件试试"],
  [/^invalid size/, "文件太大，超过了上传上限"],
  [/^duration_seconds/, "没读到这个文件的时长，换一个文件试试"],
];

/** 把上传失败换成用户能懂的一句：存储写入失败、服务端的英文报错都不原样给人看；本地校验的中文原因照常。 */
function friendlyUploadError(error: unknown): unknown {
  if (!(error instanceof Error) || error instanceof TypeError || HAS_CHINESE.test(error.message)) return error;
  const reason = SERVER_REASONS.find(([pattern]) => pattern.test(error.message))?.[1] ?? UPLOAD_FAILED;
  return new Error(reason, { cause: error });
}

/**
 * 沿用生成页的上传（素材对本人私有、同样的格式与大小校验），按画布用途上传：视频不套生成页参考视频的
 * 3–10 秒——画布里的视频要喂给哪个模型、合不合适，运行前按模型检查。
 */
export async function uploadCanvasFile(original: File, media: UploadMedia, queryClient?: QueryClient): Promise<string> {
  // 浏览器没给类型的（按扩展名认出来的）补上类型再传，免得上传函数按空类型拒掉
  const file = original.type ? original : new File([original], original.name, { type: effectiveMime(original) });
  try {
    if (media === "image") {
      return (await uploadInputAsset(file, { allowedMimeTypes: CANVAS_IMAGE_MIMES }, {...CANVAS_UPLOAD,queryClient})).asset_id;
    }
    if (media === "audio") return (await uploadInputAudioAsset(file, undefined, CANVAS_UPLOAD)).asset_id;
    return (await uploadInputVideoAsset(file, {}, {...CANVAS_UPLOAD,queryClient})).asset_id;
  } catch (error) {
    throw friendlyUploadError(error);
  }
}
