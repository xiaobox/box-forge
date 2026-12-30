export const DEFAULT_IMAGE_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
const DEFAULT_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export interface ImageInputConstraints {
  maxBytes?: number | null;
  maxBytesSource?: "model" | "platform" | null;
  allowedMimeTypes?: readonly string[] | null;
  minWidth?: number | null;
  minHeight?: number | null;
  maxWidth?: number | null;
  maxHeight?: number | null;
  minAspectRatio?: number | null;
  maxAspectRatio?: number | null;
}

export interface ImageFileMetadata {
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
}

export function getViduStartEndPairError(
  first: { width?: number | null; height?: number | null },
  tail: { width?: number | null; height?: number | null },
): string | null {
  const firstWidth = first.width ?? null;
  const firstHeight = first.height ?? null;
  const tailWidth = tail.width ?? null;
  const tailHeight = tail.height ?? null;
  if (
    firstWidth == null ||
    firstHeight == null ||
    tailWidth == null ||
    tailHeight == null ||
    Math.min(firstWidth, firstHeight, tailWidth, tailHeight) <= 0
  ) {
    return null;
  }
  const widthRatio = firstWidth / tailWidth;
  const heightRatio = firstHeight / tailHeight;
  if (
    widthRatio >= 0.8 &&
    widthRatio <= 1.25 &&
    heightRatio >= 0.8 &&
    heightRatio <= 1.25
  ) {
    return null;
  }
  return (
    `首尾帧尺寸不接近：首帧 ${firstWidth}×${firstHeight}px，` +
    `尾帧 ${tailWidth}×${tailHeight}px。` +
    "Vidu 要求两张图的宽、高比例分别在 0.8–1.25 之间；" +
    "建议调整为相同分辨率后再生成。"
  );
}

export function formatImageBytes(sizeBytes: number): string {
  const mb = sizeBytes / 1024 / 1024;
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}

export function detectImageMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "tif" || ext === "tiff") return "image/tiff";
  if (ext === "bmp") return "image/bmp";
  return "";
}

async function readImageDimensions(
  file: File,
): Promise<{ width: number; height: number }> {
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

function effectiveAllowedMimeTypes(
  constraints: ImageInputConstraints = {},
): readonly string[] {
  return constraints.allowedMimeTypes?.length
    ? constraints.allowedMimeTypes
    : DEFAULT_IMAGE_MIME_TYPES;
}

function mimeLabel(mime: string): string {
  if (mime === "image/jpeg") return "JPG / JPEG";
  if (mime === "image/png") return "PNG";
  if (mime === "image/webp") return "WebP";
  if (mime === "image/gif") return "GIF";
  if (mime === "image/tiff") return "TIFF";
  if (mime === "image/bmp") return "BMP";
  return mime || "未知格式";
}

function formatImageMimeTypes(mimeTypes: readonly string[]): string {
  return mimeTypes.map(mimeLabel).join(" / ");
}

function formatAspectRatio(value: number): string {
  if (value >= 1) return `${Number.isInteger(value) ? value : value.toFixed(1)}:1`;
  const inverse = 1 / value;
  return `1:${Number.isInteger(inverse) ? inverse : inverse.toFixed(1)}`;
}

function formatAspectRange(minAspect: number | null, maxAspect: number | null): string {
  if (minAspect && maxAspect) {
    return `${formatAspectRatio(minAspect)} 到 ${formatAspectRatio(maxAspect)}`;
  }
  if (minAspect) return `不窄于 ${formatAspectRatio(minAspect)}`;
  if (maxAspect) return `不宽于 ${formatAspectRatio(maxAspect)}`;
  return "允许范围";
}

export function imageConstraintBadges(
  constraints: ImageInputConstraints = {},
): string[] {
  const maxBytes = constraints.maxBytes ?? DEFAULT_IMAGE_UPLOAD_MAX_BYTES;
  const badges = [formatImageMimeTypes(effectiveAllowedMimeTypes(constraints))];
  const maxBytesSource =
    constraints.maxBytesSource ?? (constraints.maxBytes == null ? "platform" : "model");
  const maxBytesPrefix = maxBytesSource === "platform" ? "平台≤" : "≤";
  badges.push(`${maxBytesPrefix}${formatImageBytes(maxBytes)}`);
  const minWidth = constraints.minWidth ?? null;
  const minHeight = constraints.minHeight ?? null;
  if (minWidth && minHeight) badges.push(`≥${minWidth}×${minHeight}px`);
  const maxWidth = constraints.maxWidth ?? null;
  const maxHeight = constraints.maxHeight ?? null;
  if (maxWidth && maxHeight) badges.push(`≤${maxWidth}×${maxHeight}px`);
  const minAspect = constraints.minAspectRatio ?? null;
  const maxAspect = constraints.maxAspectRatio ?? null;
  if (minAspect && maxAspect) {
    badges.push(`${formatAspectRatio(minAspect)}-${formatAspectRatio(maxAspect)}`);
  }
  return badges;
}

export function imageAcceptAttribute(
  constraints: ImageInputConstraints = {},
): string {
  return effectiveAllowedMimeTypes(constraints).join(",");
}

export function validateImageMetadata(
  meta: {
    mimeType?: string | null;
    sizeBytes?: number | null;
    width?: number | null;
    height?: number | null;
  },
  constraints: ImageInputConstraints = {},
  label = "图片",
): string | null {
  const allowedMimeTypes = effectiveAllowedMimeTypes(constraints);
  if (meta.mimeType && !allowedMimeTypes.includes(meta.mimeType)) {
    return `${label}只支持 ${formatImageMimeTypes(allowedMimeTypes)}（当前 ${mimeLabel(meta.mimeType)}）`;
  }
  const maxBytes = constraints.maxBytes ?? DEFAULT_IMAGE_UPLOAD_MAX_BYTES;
  if (typeof meta.sizeBytes === "number" && meta.sizeBytes > maxBytes) {
    return `${label}不能超过 ${formatImageBytes(maxBytes)}（当前 ${formatImageBytes(meta.sizeBytes)}）`;
  }
  const width = meta.width ?? null;
  const height = meta.height ?? null;
  if (width == null || height == null) return null;
  const minWidth = constraints.minWidth ?? null;
  const minHeight = constraints.minHeight ?? null;
  if ((minWidth && width < minWidth) || (minHeight && height < minHeight)) {
    return `${label}宽高需要 ≥ ${minWidth ?? 1}×${minHeight ?? 1}px（当前 ${width}×${height}px）`;
  }
  const maxWidth = constraints.maxWidth ?? null;
  const maxHeight = constraints.maxHeight ?? null;
  if ((maxWidth && width > maxWidth) || (maxHeight && height > maxHeight)) {
    return `${label}宽高需要 ≤ ${maxWidth ?? "不限"}×${maxHeight ?? "不限"}px（当前 ${width}×${height}px）`;
  }
  const minAspect = constraints.minAspectRatio ?? null;
  const maxAspect = constraints.maxAspectRatio ?? null;
  if (height > 0 && (minAspect || maxAspect)) {
    const aspect = width / height;
    if ((minAspect && aspect < minAspect) || (maxAspect && aspect > maxAspect)) {
      return `${label}比例需要在 ${formatAspectRange(minAspect, maxAspect)} 之间（当前 ${width}:${height}）`;
    }
  }
  return null;
}

export async function validateImageFile(
  file: File,
  constraints: ImageInputConstraints = {},
): Promise<ImageFileMetadata> {
  const mimeType = detectImageMime(file);
  if (!mimeType) {
    throw new Error(
      `无法识别图片格式，请上传 ${formatImageMimeTypes(effectiveAllowedMimeTypes(constraints))}`,
    );
  }
  const preDimensionError = validateImageMetadata(
    { mimeType, sizeBytes: file.size },
    constraints,
  );
  if (preDimensionError) throw new Error(preDimensionError);
  let dimensions;
  try { dimensions = await readImageDimensions(file); }
  catch (error) {
    // Only an explicitly permitted TIFF may defer browser decoding to the server.
    if (mimeType !== "image/tiff" || !constraints.allowedMimeTypes?.includes("image/tiff")) throw error;
    return { mimeType, sizeBytes: file.size };
  }
  const meta: ImageFileMetadata = {
    mimeType,
    sizeBytes: file.size,
    width: dimensions.width,
    height: dimensions.height,
  };
  const error = validateImageMetadata(meta, constraints);
  if (error) throw new Error(error);
  return meta;
}
