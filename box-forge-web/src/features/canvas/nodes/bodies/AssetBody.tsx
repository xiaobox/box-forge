import { CircleAlert, Plus } from "lucide-react";
import { cx } from "../../../../shared/components/forge/utils";
import { useCanvasUi } from "../../editor/CanvasEditorContext";
import type { Media } from "../../types";
import { useAssetPreview } from "../assetPreviewsContext";
import { MediaPreview } from "../MediaPreview";
import { PreviewZoom } from "../PreviewZoom";

interface Props {
  nodeId: string;
  assetId: string | null;
  media: Media | null;
  empty: string;
}

/**
 * 上传 / 资源库卡片主体：素材预览；还没选素材时一块虚线占位；上传中显示文件名，失败说原因并指向浮层重新选。
 * 上传中 / 失败的占位与图片 / 视频预览同为 16:9、音频一行高，传完换成预览时卡片不跳。
 */
export function AssetBody({ nodeId, assetId, media, empty }: Props) {
  const upload = useCanvasUi((s) => s.uploads[nodeId]);
  const preview = useAssetPreview(assetId);
  const shape = media === "audio" ? "min-h-11 py-2" : "aspect-video";
  if (upload && upload.error === null) {
    return (
      <div
        role="status"
        className={cx("flex flex-col items-center justify-center gap-2 rounded-md bg-surface-2 px-3 text-xs text-fg-muted", shape)}
      >
        <span className="forge-dots text-ember-text" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        <span className="max-w-full truncate" title={upload.fileName}>{`正在上传 ${upload.fileName}`}</span>
      </div>
    );
  }
  if (upload?.error && !assetId) {
    return (
      <div
        role="alert"
        className={cx(
          "flex flex-col items-center justify-center gap-1 rounded-md border border-dashed border-error/40 px-3 py-2 text-center text-xs text-error",
          shape,
        )}
      >
        <CircleAlert size={14} strokeWidth={1.75} aria-hidden />
        <span className="line-clamp-2 break-words">{upload.error}</span>
        <span className="text-2xs text-fg-subtle">选中节点后可以重新选择文件</span>
      </div>
    );
  }
  if (!assetId) {
    return (
      <div className="flex h-20 items-center justify-center gap-1.5 rounded-md border border-dashed border-fg-subtle/40 text-xs text-fg-subtle">
        <Plus size={14} strokeWidth={1.75} aria-hidden />
        {empty}
      </div>
    );
  }
  const card = <MediaPreview preview={preview} media={media} degradeAtLowZoom />;
  return preview?.available ? <PreviewZoom assetId={assetId} nodeId={nodeId}>{card}</PreviewZoom> : card;
}
