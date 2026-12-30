import { Film, Image as ImageIcon, Link2Off, X } from "lucide-react";
import { useState } from "react";
import { Hint } from "../../components/Hint";
import { useCanvasEditor, useCanvasUiStore } from "../../editor/CanvasEditorContext";
import { useRefAsset, useRefMedia, useRefOrigin } from "../../hooks/useSourceValue";
import { useCanvasDocument } from "../../store/useCanvasDocument";
import { useAssetPreview, useRefreshAssetPreview } from "../../nodes/assetPreviewsContext";
import type { Ref } from "../../types";

interface Props {
  value: Ref;
  /** 角标：「图1」「首帧」「素材2」（要短，放得进缩略图左上角）。 */
  label: string;
  /** 读屏与按钮名里的叫法，默认同角标（「要修改的视频」这类角标放不下的另给）。 */
  name?: string;
  readonly: boolean;
  onRemove: () => void;
}

/** 一件素材的缩略图：角标、来源（上游节点名 / 本机附件 / 作品已删除）、悬停出现的移除（附件）或断开（连线）。 */
export function RefTile({ value, label, name = label, readonly, onRemove }: Props) {
  const { canvasId } = useCanvasEditor();
  const ui = useCanvasUiStore();
  const assetId = useRefAsset(canvasId, value);
  const preview = useAssetPreview(assetId);
  const refresh = useRefreshAssetPreview();
  const media = useRefMedia(value);
  const origin = useRefOrigin(value);
  // 上游连线的来源节点：详情里「在画布上修改」跳到它；本机附件没有来源节点
  const sourceId = useCanvasDocument((s) => ("edge" in value ? (s.snapshot.edges[value.edge]?.source ?? undefined) : undefined));
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const isEdge = "edge" in value;
  const missing = preview !== undefined && !preview.available;
  const poster = preview?.available ? (preview.thumb_url ?? preview.card_url ?? null) : null;
  const original = preview?.available ? (preview.media_url ?? null) : null;
  // 与卡片 MediaPreview 同一套退路：上传图没有派生图就用原图；上传视频没有封面，挂只读元数据的静音 <video> 取 0.1 秒当静帧
  const still = poster ?? (media === "image" ? original : null);
  const videoStill = !poster && media === "video" && original ? `${original}#t=0.1` : null;
  // 签名地址过期：请画布重签，新地址到了重新取；画布没去重签（文件本身读不出）就退回图标
  const onError = (src: string) => {
    if (!preview || !refresh(preview.asset_id)) setFailedSrc(src);
  };
  const Placeholder = media === "video" ? Film : ImageIcon;
  return (
    <figure data-ref-tile className="group relative w-16 shrink-0">
      <div className="relative h-16 w-16 overflow-hidden rounded-md border border-border bg-surface-2">
        {still && still !== failedSrc ? (
          <img
            src={still}
            alt={`${name}：${origin}`}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => onError(still)}
            className="h-full w-full object-cover"
          />
        ) : videoStill && videoStill !== failedSrc ? (
          <video
            src={videoStill}
            preload="metadata"
            muted
            playsInline
            aria-hidden
            tabIndex={-1}
            onError={() => onError(videoStill)}
            className="pointer-events-none h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-fg-subtle">
            <Placeholder size={16} aria-hidden />
          </span>
        )}
        {/* 点缩略图打开完整预览（作品详情弹层）；角标与移除按钮叠在它上面 */}
        {assetId && preview?.available && (
          <button
            type="button"
            aria-label={`放大预览${name}`}
            onClick={() => ui.getState().openAssetPreview(assetId, undefined, sourceId)}
            className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500/40"
          />
        )}
        {media === "video" && (still || videoStill) && (
          <span aria-hidden className="pointer-events-none absolute bottom-1 right-1 inline-flex rounded-sm bg-surface/90 p-0.5 text-fg-muted">
            <Film size={10} />
          </span>
        )}
        <span className="pointer-events-none absolute left-1 top-1 rounded-sm bg-surface/90 px-1 text-2xs font-medium text-fg">{label}</span>
        {!readonly && (
          <Hint label={isEdge ? "断开这条连线（上游节点保留）" : "从这个节点移除"}>
            <button
              type="button"
              aria-label={`${isEdge ? "断开" : "移除"}${name}`}
              onClick={onRemove}
              className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-sm bg-surface/90 text-fg-muted opacity-0 transition-opacity duration-instant hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 group-hover:opacity-100"
            >
              {isEdge ? <Link2Off size={12} aria-hidden /> : <X size={12} aria-hidden />}
            </button>
          </Hint>
        )}
      </div>
      <figcaption className={missing ? "mt-1 truncate text-2xs text-error" : "mt-1 truncate text-2xs text-fg-muted"} title={origin}>
        {missing ? "作品已删除" : origin}
      </figcaption>
    </figure>
  );
}
