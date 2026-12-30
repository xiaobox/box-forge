/**
 * 从 paste / drop 的 DataTransfer 里挑出图片 File。
 *
 * 兼容三种来源：
 *  - 网页右键「复制图片」：item.kind='file' + type='image/png'（blob，file.name 常空或 'image.png'）
 *  - Finder/Explorer 复制图片文件：file.name 是原文件名
 *  - macOS 截图（Cmd+Ctrl+Shift+4）：同网页右键复制
 *
 * 文件名缺失时 synthesize 一个，避免后端按扩展名嗅探时炸（uploadInputAsset 走 multipart/form-data）。
 */
function fileNameOrSynthesize(file: File, mime: string, suffix = ""): File {
  if (file.name && file.name !== "") return file;
  const ext = mime.split("/")[1] ?? "png";
  return new File([file], `pasted-${Date.now()}${suffix}.${ext}`, {
    type: mime,
  });
}

export function extractImageFromClipboard(
  data: DataTransfer | null,
): File | null {
  if (!data) return null;
  for (let i = 0; i < data.items.length; i++) {
    const item = data.items[i];
    if (item.kind !== "file") continue;
    if (!item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (!file) continue;
    return fileNameOrSynthesize(file, item.type);
  }
  return null;
}

export function extractImagesFromClipboard(
  data: DataTransfer | null,
): File[] {
  if (!data) return [];
  const out: File[] = [];
  for (let i = 0; i < data.items.length; i++) {
    const item = data.items[i];
    if (item.kind !== "file") continue;
    if (!item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (!file) continue;
    out.push(fileNameOrSynthesize(file, item.type, `-${i}`));
  }
  return out;
}
