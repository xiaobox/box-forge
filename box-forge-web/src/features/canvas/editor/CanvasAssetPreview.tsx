import { useReferenceImageMetadata } from "../../../shared/hooks/useReferenceImageMetadata";
import { referenceImagePreviewSource } from "../../../shared/hooks/referenceImageMetadata";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ASSET_URL_QUERY_KEY_PREFIX, GENERATION_DETAIL_QUERY_KEY_PREFIX } from "../../library/queryKeys";
import { getAssetDownloadUrl, getGeneration } from "../../text-to-image/api";
import { useCanvasModels } from "../hooks/useCanvasModels";
import { workModelName } from "../lib/modelCatalog";
import { useAssetPreview, useAssetPreviewStatus } from "../nodes/assetPreviewsContext";
import { useExternalAssetSource, type ExternalAssetSource } from "../nodes/externalAssetSource";
import { useCanvasDocument } from "../store/useCanvasDocument";
import { CanvasAssetDetail } from "./CanvasAssetDetail";
import { useCanvasEditor, useCanvasUi, useCanvasUiStore } from "./CanvasEditorContext";
import type { AssetPreviewRequest } from "./canvasUiStore";

/** 关掉后留着弹层播完收起动画（180ms）再卸下，与「我的作品」卡片同一做法。 */
const UNMOUNT_DELAY_MS = 220;
const URL_STALE_MS = 30 * 60 * 1000;

interface DialogProps {
  request: AssetPreviewRequest;
  open: boolean;
  onClose: () => void;
}

/**
 * 画布里的素材（生成作品、上传的素材）：标题是节点名（上传的素材是文件名），模型按画布模型目录显示系列名；
 * 「在画布上修改」回到产出它的节点（只读查看、不知道是哪个节点时没有）。
 */
function PreviewDialog({ request, open, onClose, onEdit }: DialogProps & { onEdit: (nodeId: string) => void }) {
  const ui = useCanvasUiStore();
  const { readonly } = useCanvasEditor();
  const { assetId, nodeId } = request;
  const preview = useAssetPreview(assetId);
  const status = useAssetPreviewStatus();
  const nodeName = useCanvasDocument((s) => (nodeId ? (s.snapshot.nodes[nodeId]?.name ?? null) : null));
  const nodePresent = useCanvasDocument((s) => (nodeId ? nodeId in s.snapshot.nodes : false));
  const { catalog, models, isLoading: modelsLoading } = useCanvasModels();
  const generationId = preview?.generation_id ?? null;
  const generation = useQuery({
    queryKey: [...GENERATION_DETAIL_QUERY_KEY_PREFIX, generationId],
    queryFn: () => getGeneration(generationId as string),
    enabled: generationId !== null,
  });
  const download = useQuery({
    queryKey: [...ASSET_URL_QUERY_KEY_PREFIX, assetId],
    queryFn: () => getAssetDownloadUrl(assetId),
    staleTime: URL_STALE_MS,
  });
  const imageCheck = useReferenceImageMetadata(assetId, preview?.mime_type ?? download.data?.mime_type);
  // 开着时素材变得不可用（别处删了作品、预览重读）：关掉并清掉打开记录，画布的空格平移随之恢复。
  // 还没取到（undefined）时继续等；整批获取失败则关掉并说明，不能留下空弹层锁住画布。
  const unavailable = preview !== undefined && (!preview.available || !preview.media);
  const previewFailed = preview === undefined && status.state === "failed";
  useEffect(() => {
    if (unavailable || previewFailed) {
      ui.getState().closeAssetPreview();
      if (previewFailed && open && status.state === "failed") ui.getState().showHint(status.message);
    }
  }, [unavailable, previewFailed, open, status, ui]);
  if (!preview?.available || !preview.media) return null;
  if (imageCheck.error) return <div role="status" className="fixed bottom-6 left-1/2 z-50 rounded-md bg-surface px-3 py-2 text-xs text-fg-muted">{imageCheck.error}{imageCheck.canRetry && <button type="button" className="ml-2 text-ember-text" onClick={() => void imageCheck.retry()}>重新检查</button>}<button type="button" className="ml-2" onClick={() => ui.getState().closeAssetPreview()}>关闭</button></div>;
  // 生成记录、下载地址、模型目录与能力表都到了再弹：免得标题、提示词、模型名从空白跳成内容，也免得图片 / 视频先挂一个空地址
  // （空 src 会让浏览器重新请求整页）
  if ((generationId !== null && generation.isPending) || download.isPending) return null;
  const work = generation.data;
  if (work && modelsLoading) return null;
  const output = work?.output_assets?.find((item) => item.asset_id === assetId);
  const uploaded = generationId === null;
  return (
    <CanvasAssetDetail
      open={open}
      onClose={onClose}
      assetId={assetId}
      media={preview.media}
      url={download.data?.download_url ?? ""}
      imagePreviewUrl={referenceImagePreviewSource(preview.mime_type ?? download.data?.mime_type, null, imageCheck.metadata?.preview_data_url)}
      thumbnailUrl={preview.mime_type === "image/tiff" ? imageCheck.metadata?.preview_data_url ?? null : download.data?.thumbnail_url ?? preview.thumb_url ?? null}
      urlError={download.isError ? "下载链接加载失败，请稍后重试" : null}
      siblings={work ? request.siblings : undefined}
      durationSeconds={preview.duration_seconds ?? null}
      textExcerpt={preview.text_excerpt ?? null}
      charCount={output?.char_count ?? null}
      title={uploaded ? (preview.name ?? null) : nodeName}
      caption={uploaded ? "上传的素材" : null}
      work={
        work
          ? {
              kind: work.kind,
              modelId: work.model_id,
              modelName: workModelName(catalog, models, work.model_id),
              prompt: work.prompt,
              params: work.params ?? null,
              createdAt: work.created_at,
              favoriteCount: output?.favorite_count ?? 0,
            }
          : null
      }
      // 只读查看只能看：不给在画布上修改、下载（PRD §9）。下载地址仍要取，播放与大图靠它
      viewOnly={readonly}
      downloadable={!readonly}
      downloadName={uploaded ? (preview.name ?? null) : null}
      edit={readonly || !nodeId ? null : { missing: !nodePresent, onEdit: () => onEdit(nodeId) }}
    />
  );
}

/**
 * 外部来源（模版示例，C48）：不取生成记录与下载地址，大图 / 播放直接用预览里的同源地址；标题是示例名称、
 * 上方一行说明来源，只看（没有「在画布上修改」、没有下载）；多个示例不左右翻（每个节点只有一个示例）。
 * 地址取不到就关掉，不挂空地址。
 */
function ExternalPreviewDialog({ request, open, onClose, source }: DialogProps & { source: ExternalAssetSource }) {
  const ui = useCanvasUiStore();
  const { assetId } = request;
  const preview = useAssetPreview(assetId);
  const status = useAssetPreviewStatus();
  const imageCheck = useReferenceImageMetadata(assetId, preview?.mime_type, undefined, source.imageMetadataSource);
  const url = preview?.media_url ?? "";
  const previewMedia = preview?.available ? (preview.media ?? null) : null;
  // 能打开的媒体：有类型，且是文本或有地址；否则为 null。加载中继续等，批次失败或取到了却打不开时关闭。
  const media = previewMedia !== null && (previewMedia === "text" || url !== "") ? previewMedia : null;
  const unusable = preview !== undefined && media === null;
  const previewFailed = preview === undefined && status.state === "failed";
  useEffect(() => {
    if (unusable || previewFailed) {
      ui.getState().closeAssetPreview();
      if (previewFailed && open && status.state === "failed") ui.getState().showHint(status.message);
    }
  }, [unusable, previewFailed, open, status, ui]);
  if (!preview || media === null) return null;
  if (imageCheck.error) return <div role="status" className="fixed bottom-6 left-1/2 z-50 rounded-md bg-surface px-3 py-2 text-xs text-fg-muted">{imageCheck.error}{imageCheck.canRetry && <button type="button" className="ml-2 text-ember-text" onClick={() => void imageCheck.retry()}>重新检查</button>}<button type="button" className="ml-2" onClick={onClose}>关闭</button></div>;
  return (
    <CanvasAssetDetail
      open={open}
      onClose={onClose}
      assetId={assetId}
      media={media}
      url={url}
      imagePreviewUrl={imageCheck.metadata?.preview_data_url}
      thumbnailUrl={preview.mime_type === "image/tiff" ? imageCheck.metadata?.preview_data_url ?? null : preview.thumb_url ?? preview.card_url ?? null}
      durationSeconds={preview.duration_seconds ?? null}
      textExcerpt={preview.text_excerpt ?? null}
      textSource={media === "text" ? source.textSource(assetId) : null}
      title={preview.name ?? "示例"}
      caption={source.caption}
      work={null}
      viewOnly
      downloadable={false}
      edit={null}
    />
  );
}

/**
 * 画布里的完整预览（2026-10-05；2026-10-07 起是画布自己的详情 CanvasAssetDetail，D8）：卡片只做轻量预览（静音悬停播放、
 * 文字截断），「放大预览」、双击结果区、点浮层里的缩略图打开详情——视频有声音与进度条、图片大图、音频播放器、文本全文，
 * 多张结果左右翻；要改就点「在画布上修改」回到节点，不跳生成页。挂在 React Flow 画布层之外（与浮层并列）：弹层里的点击、
 * 按键不会冒泡成画布上的操作。只读查看同样能打开，但只能看。外部来源（模版预览）见 ExternalPreviewDialog（C48）。
 */
export function CanvasAssetPreview() {
  const request = useCanvasUi((s) => s.assetPreview);
  const ui = useCanvasUiStore();
  // 卸下时（离开编辑页、编辑区重挂）不留打开记录：画布的空格平移看的就是它
  useEffect(() => () => ui.getState().closeAssetPreview(), [ui]);
  const [shown, setShown] = useState<AssetPreviewRequest | null>(request);
  if (request && request !== shown) setShown(request);
  useEffect(() => {
    if (request) return;
    const timer = window.setTimeout(() => setShown(null), UNMOUNT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [request]);
  // 关掉后焦点回到打开它的元素（「放大预览」等，spec §6.3 / C49）：弹层没有 Radix 的触发按钮，不还的话焦点掉到页面上。
  // 打开时在布局阶段记下（弹层在之后的副作用里才把焦点移进去）；关上时在副作用里还（弹层此时已解除焦点圈定）
  const open = request !== null;
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);
  useEffect(() => {
    if (open) return;
    const target = opener.current;
    opener.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [open]);
  const external = useExternalAssetSource();
  if (!shown) return null;
  const onClose = () => ui.getState().closeAssetPreview();
  // 在画布上修改：关掉详情，选中产出它的节点并打开浮层。焦点不还给打开详情的按钮，交进浮层第一个可编辑项
  const onEdit = (nodeId: string) => {
    opener.current = null;
    ui.getState().closeAssetPreview();
    ui.getState().selectAndOpen(nodeId, { focus: true });
  };
  return external ? (
    <ExternalPreviewDialog key={shown.assetId} request={shown} open={open} onClose={onClose} source={external} />
  ) : (
    <PreviewDialog key={shown.assetId} request={shown} open={open} onClose={onClose} onEdit={onEdit} />
  );
}
