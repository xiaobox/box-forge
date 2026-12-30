import { CircleAlert, LibraryBig, Upload, X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "../../../shared/components/forge";
import { useCanvasActions } from "../editor/CanvasActionsContext";
import { useCanvasEditor, useCanvasUi, useCanvasUiStore } from "../editor/CanvasEditorContext";
import { MEDIA_LABEL } from "../lib/nodeRegistry";
import { clearExampleInputOp } from "../lib/templateEdit";
import { fromKindLabel } from "../library/libraryTabs";
import { useAssetPreview } from "../nodes/assetPreviewsContext";
import { MediaPreview } from "../nodes/MediaPreview";
import { PreviewZoom } from "../nodes/PreviewZoom";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasNodeOf } from "../types";

type AssetNode = CanvasNodeOf<"upload"> | CanvasNodeOf<"library">;

const META_CHIP = "max-w-full truncate rounded-sm bg-surface-2 px-1.5 py-0.5";

/** 上传 / 资源库：素材预览 + 来源；选择 / 替换文件、选择 / 换一个作品；上传中与失败原因。 */
export function AssetInspector({ nodeId, node, readonly }: { nodeId: string; node: AssetNode; readonly: boolean }) {
  const { templateEdit = false } = useCanvasEditor();
  const actions = useCanvasActions();
  const ui = useCanvasUiStore();
  const store = useCanvasDocStore();
  const upload = useCanvasUi((s) => s.uploads[nodeId]);
  // 替换失败（节点还是原来的素材）的原因只说到这次看完：关掉浮层、换选节点后清掉。
  // 初次上传失败（节点还没有素材）的原因留在卡片上，直到重新选文件或删掉节点。
  useEffect(
    () => () => {
      const node = store.getState().snapshot.nodes[nodeId];
      const hasAsset = (node?.type === "upload" || node?.type === "library") && !!node.data.asset_id;
      if (hasAsset && ui.getState().uploads[nodeId]?.error) ui.getState().clearUpload(nodeId);
    },
    [nodeId, store, ui],
  );
  const hasOutgoing = useCanvasDocument((s) => Object.values(s.snapshot.edges).some((edge) => edge.source === nodeId));
  const { asset_id: assetId, media } = node.data;
  const preview = useAssetPreview(assetId);
  const isUpload = node.type === "upload";
  const uploadMedia = node.type === "upload" ? node.data.media : null;
  const uploading = !!upload && upload.error === null;
  // 上传节点说文件名；资源库说作品来自哪类生成
  const origin = isUpload ? (preview?.available ? preview.name : null) : fromKindLabel(node.data.from_kind);

  return (
    <div className="space-y-3">
      {uploading ? (
        <div className="flex h-24 flex-col items-center justify-center gap-2 rounded-md bg-surface-2 px-3 text-xs text-fg-muted">
          <span className="forge-dots text-ember-text" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          <span className="max-w-full truncate" role="status">{`正在上传 ${upload.fileName}`}</span>
        </div>
      ) : assetId && preview?.available ? (
        <PreviewZoom assetId={assetId} nodeId={nodeId}>
          <MediaPreview preview={preview} media={media} capped />
        </PreviewZoom>
      ) : assetId ? (
        <MediaPreview preview={preview} media={media} capped />
      ) : upload?.error ? null : (
        <p className="text-xs text-fg-subtle">{isUpload ? "还没有选择文件。" : "还没有选择作品。"}</p>
      )}
      {(media || origin) && !uploading && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-2xs text-fg-muted">
          {media && <span className="shrink-0 rounded-sm bg-surface-2 px-1.5 py-0.5">{MEDIA_LABEL[media]}</span>}
          {origin && (
            <span className={META_CHIP} title={origin}>
              {origin}
            </span>
          )}
        </div>
      )}
      {upload?.error && (
        <p role="alert" className="flex items-start gap-1.5 text-xs leading-relaxed text-error">
          <CircleAlert size={13} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden />
          <span>{upload.error}</span>
        </p>
      )}
      {!readonly &&
        !templateEdit &&
        (isUpload ? (
          <Button
            size="sm"
            variant="anvil"
            iconLeft={<Upload size={14} />}
            disabled={uploading}
            onClick={() => {
              // 下一次操作开始：上一次替换失败的原因不再挂着
              if (assetId && upload?.error) ui.getState().clearUpload(nodeId);
              actions.chooseUploadFile({ kind: "replace", nodeId, media: uploadMedia });
            }}
          >
            {assetId ? "替换文件" : "选择文件"}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="anvil"
            iconLeft={<LibraryBig size={14} />}
            onClick={() => actions.openLibraryPicker({ kind: "replace", nodeId })}
          >
            {assetId ? "换一个作品" : "选择作品"}
          </Button>
        ))}
      {!readonly && !templateEdit && isUpload && media && (
        <p className="text-2xs leading-relaxed text-fg-subtle">{`这个上传节点只能换${MEDIA_LABEL[media]}；要换类型请新建一个上传节点。`}</p>
      )}
      {!readonly && !templateEdit && !isUpload && hasOutgoing && (
        <p className="text-2xs leading-relaxed text-fg-subtle">已有连线，只能换同类作品。</p>
      )}
      {templateEdit && (
        <div className="space-y-2">
          {assetId && (
            <Button
              size="sm"
              variant="ghost"
              iconLeft={<X size={14} />}
              disabled={readonly}
              onClick={() => {
                if (readonly) return;
                store.getState().commit([clearExampleInputOp(nodeId, node)], { label: "移除示例素材" });
              }}
            >
              移除示例素材
            </Button>
          )}
          <p className="text-2xs leading-relaxed text-fg-subtle">示例素材只能在画布里发布时带上</p>
        </div>
      )}
    </div>
  );
}
