import { AudioLines, FileText, Film } from "lucide-react";
import { MEDIA_LABEL } from "../lib/nodeRegistry";
import type { CanvasAssetPreview } from "../types";

/** 发布弹窗里一件要公开的素材：64 方格缩略图（图片 / 视频封面），音频与文本放图标；悬停看名称。 */
export function PublishAssetTile({ preview }: { preview: CanvasAssetPreview }) {
  const image = preview.card_url ?? preview.thumb_url ?? (preview.media === "image" ? (preview.media_url ?? null) : null);
  // 没有名字时按媒体类型叫，读屏与悬停都有说法
  const name = preview.name || (preview.media ? MEDIA_LABEL[preview.media] : "素材");
  return (
    <li title={name} className="relative h-16 w-16 overflow-hidden rounded-md border border-border bg-surface-2">
      {image ? (
        <img src={image} alt={name} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
      ) : (
        <span role="img" aria-label={name} className="flex h-full w-full items-center justify-center text-fg-subtle">
          {preview.media === "audio" ? <AudioLines size={18} strokeWidth={1.75} /> : preview.media === "text" ? <FileText size={18} strokeWidth={1.75} /> : <Film size={18} strokeWidth={1.75} />}
        </span>
      )}
      {preview.media === "video" && image && (
        <span aria-hidden className="absolute bottom-0.5 right-0.5 rounded-sm bg-bg/80 p-0.5 text-fg">
          <Film size={10} strokeWidth={2} />
        </span>
      )}
    </li>
  );
}
