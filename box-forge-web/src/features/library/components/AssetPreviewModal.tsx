import * as Dialog from "@radix-ui/react-dialog";
import {
  Check,
  Download,
  Link as LinkIcon,
  Scissors,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  ExpandableText,
  ForgeDialogCloseButton,
  ParamsDisplay,
  ProjectAttribution,
  PromptDetailAside,
  ProviderIcon,
  Tag,
  canExpandText,
  getProviderMeta,
  type AttributionProject,
  type AttributionTeam,
} from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { FavoriteStar } from "../../favorites/components/FavoriteStar";
import { CollectionPicker } from "../../favorites/components/CollectionPicker";
import { downloadAsset, makeAssetFilename } from "../../../lib/downloadAsset";
import { useDeleteAsset } from "../hooks/useDeleteAsset";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";
import { EditableProjectAttribution } from "./EditableProjectAttribution";
import { InputImageStrip } from "./InputImageStrip";
import { InputVideoStrip } from "./InputVideoStrip";
import { ApiError } from "../../../lib/api";
import type { CanvasRef, GenerationKind } from "../../../lib/types";
import { CanvasSourceRow } from "../../../shared/canvas-source/CanvasSourceRow";
import { useModelAvailability } from "../../../shared/hooks/useModelAvailability";
import { useVideoEditEntry } from "../../../shared/hooks/useVideoEditEntry";
import { AssetMediaPane } from "../../../shared/asset-media/AssetMediaPane";
import { useActiveAsset } from "../../../shared/asset-media/useActiveAsset";
import { formatTimestamp } from "../../../shared/asset-media/formatTimestamp";
import { PromptCopyButton } from "../../../shared/asset-media/PromptCopyButton";

interface AssetPreviewModalProps {
  /** Controlled open state. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolved presigned download URL (full-resolution asset). */
  url: string;
  /** Presigned thumbnail URL (~30-60KB JPEG) for instant placeholder.
   *  Optional: legacy assets without thumbnails fall back to direct full-res load.
   *  视频用作 <video poster>；图片先显示这张,原图后台 fetch 完成再 swap。 */
  thumbnailUrl?: string | null;
  /** True when the asset is a video (mp4); false for image. */
  isVideo: boolean;
  assetId: string;
  modelId: string;
  prompt: string;
  createdAt: string;
  /** 关联的 generation id；用于「再次生成」复用按钮跳转。 */
  generationId: string;
  /** 关联的 generation kind；决定复用按钮跳 /t2i 还是 /t2v。 */
  kind: GenerationKind;
  /** 历史 generation 的 raw params dict；用于在右侧渲染生成参数 + seed 高亮。
   *  调用方 (LibraryPage / RecentWorksStrip) 已经手里有 generation 对象，
   *  Discover 的 lightbox 走另一个组件 (DiscoverLightbox)，所以 Modal 这里
   *  接 prop 不接 generation_id 自己 fetch（省一个 RTT）。 */
  params?: Record<string, unknown> | null;
  /** 默认 true。Discover 页他人作品传 false → 复用按钮 disabled。 */
  isMine?: boolean;
  /** 默认 true。首页 RecentWorksStrip 透传 false 隐藏「删除这张」入口。 */
  deletable?: boolean;
  /** 卡片首屏走轻量 preview 时，打开 modal 后原始下载 URL 可能还在懒加载。 */
  isResolvingUrl?: boolean;
  urlError?: string | null;
  /** 同一 generation 的全部 output asset_id(包含 entry assetId 自己),顺序 = generation.output_asset_ids。
   *  长度 > 1 时 modal 内部 AssetViewer 渲染底部 thumb 条 + 左右箭头 + 键盘导航;
   *  length ≤ 1 / undefined 时跟历史行为完全一致(只显示 entry asset)。
   *  注:caller 透传 generation.output_asset_ids 即可,modal 自己 lazy 拉每个兄弟的 download_url。 */
  siblingAssetIds?: string[];
  /** 该 asset 的收藏总数；驱动头部星标 pill 的 · N。Library 透传真实值，
   *  其余调用方（作品流出炉记录的 AssetCard 等）默认 0（仍可收藏）。 */
  favoriteCount?: number;
  /** 归属项目；有值时在模型行下方渲染归属块。 */
  project?: AttributionProject | null;
  /** 归属团队；配合 project 渲染团队行。 */
  team?: AttributionTeam | null;
  /** kind=text_to_speech 时的音频时长（秒）；播放器旁「mm:ss」展示用。
   *  其余 kind 不使用。 */
  durationSeconds?: number | null;
  /** 所属 generation 的输入素材 id；文本作品详情展示「输入图片」。 */
  inputAssetIds?: string[];
  /** 文本作品摘要 / 字数（列表已带），全文到达前占位用。 */
  textExcerpt?: string | null;
  charCount?: number | null;
  /** 来自画布（spec §5.5）：有值时在归属下面显示来源行与「在画布中打开」。 */
  canvasRef?: CanvasRef | null;
}

function routeForKind(k: GenerationKind): string {
  if (k === "text_to_image") return "/t2i";
  if (k === "digital_human") return "/avatar";
  if (k === "text_to_speech") return "/tts";
  return "/t2v";
}

function categoryLabelForKind(k: GenerationKind): string {
  if (k === "text_to_image") return "图像";
  if (k === "digital_human") return "数字人";
  if (k === "text_to_speech") return "语音";
  if (k === "text_generation") return "文本";
  return "视频";
}

export function AssetPreviewModal({
  open,
  onOpenChange,
  url,
  isVideo,
  assetId,
  modelId,
  prompt,
  createdAt,
  generationId,
  kind,
  isMine = true,
  deletable = true,
  params,
  thumbnailUrl,
  isResolvingUrl = false,
  urlError = null,
  siblingAssetIds,
  favoriteCount = 0,
  project = null,
  team = null,
  durationSeconds = null,
  inputAssetIds = [],
  textExcerpt = null,
  charCount = null,
  canvasRef = null,
}: AssetPreviewModalProps) {
  const provider = getProviderMeta(modelId);
  const navigate = useNavigate();
  const { isModelOffline } = useModelAvailability();
  const modelOffline = isModelOffline(modelId);
  const offlineReason = isMine
    ? "这款模型已下架，无法再次生成这件作品"
    : "这款模型已下架，无法做同款";
  const isDigitalHuman = kind === "digital_human";
  const isAudio = kind === "text_to_speech";
  const isText = kind === "text_generation";
  const categoryLabel = categoryLabelForKind(kind);
  const editEntry = useVideoEditEntry();
  const canEditVideo = isMine && isVideo && !isDigitalHuman && !!editEntry;
  const promptCanExpand = canExpandText(prompt, 6, 220);
  const promptMinHeightClass = promptCanExpand ? "min-h-[11rem]" : "min-h-[4.5rem]";

  const [linkCopied, setLinkCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const deleteMutation = useDeleteAsset();

  // viewer 全屏态镜像:全屏时 Esc 的语义是「退出全屏」(由 AssetViewer 消费),
  // 不该连 modal 一起关。Radix 的 escape 监听在 Dialog open 时就以 capture 注册
  // 在 document,比 AssetViewer 进全屏时才注册的监听更早 —— 同 phase 按注册顺序
  // Radix 先跑,stopImmediatePropagation 拦不住,只能靠 onEscapeKeyDown preventDefault。
  const [viewerFullscreen, setViewerFullscreen] = useState(false);
  useEffect(() => {
    if (!open) setViewerFullscreen(false);
  }, [open]);

  // 多张左右翻：entry 用调用方透传的 url，切到兄弟时按需取它的下载地址（与 AssetCard 共用缓存）
  const active = useActiveAsset({
    open,
    assetId,
    url,
    thumbnailUrl,
    isResolvingUrl,
    urlError,
    durationSeconds,
    siblingAssetIds,
  });
  const activeAssetId = active.assetId;
  const activeUrl = active.url;
  const isResolvingActive = active.isResolving;
  const activeUrlError = active.urlError;
  // download / link 状态在切换兄弟时重置,避免 stale "已复制" 闪现
  useEffect(() => {
    setDownloadError(null);
    setLinkCopied(false);
  }, [activeAssetId]);

  function handleReuse() {
    onOpenChange(false);
    navigate(`${routeForKind(kind)}?reuse=${generationId}`);
  }

  function handleEditVideo() {
    onOpenChange(false);
    // editModel hint：gemini-omni 出的片回到 gemini-omni 继续编辑链；
    // 非编辑模型（veo 等）由 useVideoEditEntry 回落默认编辑模型
    navigate(`/t2v?editAsset=${activeAssetId}&editModel=${encodeURIComponent(modelId)}`);
  }

  function handleConfirmDelete() {
    // 删除当前正在看的那张(可能是 entry 也可能是切到的某个兄弟),不是 entry assetId
    deleteMutation.mutate(activeAssetId, {
      onSuccess: () => {
        setConfirmOpen(false);
        onOpenChange(false);
      },
    });
  }

  const errorMessage = deleteMutation.isError
    ? (() => {
        const err = deleteMutation.error;
        if (err instanceof ApiError && err.status === 404) {
          return "这张作品已不存在，可能已被删除";
        }
        return "删除失败，请稍后再试";
      })()
    : undefined;

  async function handleCopyLink() {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    } catch {
      /* noop */
    }
  }

  async function handleDownload() {
    if (!activeUrl) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      await downloadAsset(
        activeUrl,
        makeAssetFilename({
          modelId,
          isVideo,
          createdAt,
          assetId: activeAssetId,
          url: activeUrl,
        }),
      );
    } catch (err) {
      setDownloadError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  // 操作区的上半截（错误提示 + 再次生成 / 下载 / 复制链接）：文本没有
  const showActionStack = !isText;

  return (
    <>
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (viewerFullscreen) e.preventDefault();
          }}
          /* inset-0 flex 容器整体 fade+zoom:transform-origin 即视口中心,视觉等价
             「面板从中心展开」,与 DiscoverLightbox 同一套 180ms 开合。调用方的
             220ms 延迟卸载(AssetCard shouldMountModal)> 180ms,
             animate-out 不会被裁断。 */
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
          /* Content 是 inset-0 包整屏,点「空白」落在 Content 内部,Radix 的
             pointerDownOutside 永不触发 —— self-target 判定补上「点面板外关闭」,
             与 DiscoverLightbox / AssetLightbox 行为对齐。 */
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <div className="grid max-h-[92vh] w-full max-w-[1200px] grid-cols-1 gap-6 overflow-y-auto overscroll-contain rounded-2xl bg-surface p-6 shadow-elev-3 lg:max-h-[88vh] lg:grid-cols-[minmax(0,1fr)_360px] lg:overflow-hidden">
            <AssetMediaPane
              media={isText ? "text" : isAudio ? "audio" : isVideo ? "video" : "image"}
              categoryLabel={categoryLabel}
              digitalHuman={isDigitalHuman}
              entryAssetId={assetId}
              active={active}
              textExcerpt={textExcerpt}
              charCount={charCount}
              onFullscreenChange={setViewerFullscreen}
            />

            {/* 共享侧栏组件负责滚动区域与最大高度。 */}
            <PromptDetailAside
              maxHeightClass="lg:max-h-[calc(88vh-3rem)]"
              header={
                <>
                  <div className="flex shrink-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                        <span
                          className="inline-block h-1 w-1 rounded-full"
                          style={{ backgroundColor: provider.color }}
                        />
                        {provider.label}
                      </p>
                      <Dialog.Title className="mt-2 truncate font-display text-lg font-bold tracking-tight text-fg">
                        {modelId}
                      </Dialog.Title>
                      <p className="mt-1 whitespace-nowrap text-xs tabular text-fg-muted">
                        {formatTimestamp(createdAt)}
                      </p>
                    </div>
                    <Dialog.Close asChild>
                      <ForgeDialogCloseButton aria-label="关闭预览" />
                    </Dialog.Close>
                  </div>
                  {/* 语音不接收藏(与卡片同口径隐藏):收藏 feed 只查 kind IN (image,video),
                      audio 收了也永不出现在收藏页 —— 入口=静默死角 + favorite_count 虚增。
                      文本同样不可收藏。 */}
                  {!isAudio && !isText && (
                    <div
                      role="group"
                      aria-label="作品操作"
                      className="mt-3 flex shrink-0 flex-wrap items-center justify-end gap-2"
                    >
                      <FavoriteStar
                        assetId={activeAssetId}
                        favoriteCount={activeAssetId === assetId ? favoriteCount : undefined}
                        showCount
                        variant="modal"
                      />
                      <CollectionPicker assetId={activeAssetId} />
                    </div>
                  )}
                  {project &&
                    (isMine && generationId ? (
                      <EditableProjectAttribution
                        generationId={generationId}
                        project={project}
                        team={team}
                      />
                    ) : (
                      <ProjectAttribution project={project} team={team} />
                    ))}
                  {canvasRef && (
                    <CanvasSourceRow source={canvasRef} onOpen={() => onOpenChange(false)} />
                  )}
                </>
              }
              promptLabel={
                <div className="mt-6 flex shrink-0 items-center justify-between">
                  <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                    {isAudio ? "合成文本" : "提示词"}
                  </p>
                  <PromptCopyButton text={prompt} />
                </div>
              }
              promptBodyClassName={cx("mt-2 rounded-md bg-surface-2/40", promptMinHeightClass)}
              promptBody={
                <ExpandableText
                  text={prompt}
                  collapsedLines={6}
                  expandThreshold={220}
                  expandLabel="展开全文"
                  collapseLabel="收起全文"
                  className="px-3 py-2.5"
                  textClassName="text-sm leading-relaxed text-fg"
                />
              }
              beforeFooter={
                <>
                  {isText && inputAssetIds.length > 0 && (
                    <div className="mt-5 shrink-0">
                      <InputImageStrip assetIds={inputAssetIds} />
                    </div>
                  )}
                  {isText && typeof params?.video_asset_id === "string" && (
                    <div className="mt-5 shrink-0">
                      <InputVideoStrip assetId={params.video_asset_id} />
                    </div>
                  )}
                  <div className="mt-5 shrink-0">
                    <ParamsDisplay params={params} kind={kind} />
                  </div>
                  <div className="mt-5 flex shrink-0 items-center gap-2 rounded-md bg-surface-2/40 px-3 py-2">
                    <ProviderIcon modelId={modelId} size={14} />
                    <span className="text-xs font-medium text-fg">
                      {provider.label}
                    </span>
                    <span className="text-fg-subtle/60">·</span>
                    <span className="truncate font-mono text-2xs text-fg-muted">
                      {modelId}
                    </span>
                  </div>
                </>
              }
              footer={
                // 文本作品只剩删除；不能删的文本（管理中心看他人作品）整个操作区都不渲染，免得留一条空分隔线。
                // 「在画布中打开」在来源行（归属下面）。
                !showActionStack && !deletable ? null : (
                  <div
                    data-testid="asset-preview-footer"
                    className="mt-4 shrink-0 border-t border-border/30 pt-4"
                  >
                    {showActionStack && (
                      <div className="flex flex-col gap-2">
                        {downloadError && (
                          <Tag variant="error">{downloadError}</Tag>
                        )}
                        {activeUrlError && <Tag variant="error">{activeUrlError}</Tag>}
                        <Button
                          variant="forge"
                          size="lg"
                          className="w-full justify-center"
                          onClick={handleReuse}
                          disabled={modelOffline}
                          title={modelOffline ? offlineReason : undefined}
                          iconLeft={<WandSparkles size={16} strokeWidth={1.75} />}
                        >
                          {isMine ? "再次生成" : "做同款"}
                        </Button>
                        {canEditVideo && (
                          <Button
                            variant="anvil"
                            size="lg"
                            className="w-full justify-center"
                            onClick={handleEditVideo}
                            iconLeft={<Scissors size={16} strokeWidth={1.75} />}
                          >
                            编辑这段视频
                          </Button>
                        )}
                        <Button
                          variant="anvil"
                          size="lg"
                          className="w-full justify-center"
                          loading={downloading}
                          onClick={handleDownload}
                          disabled={isResolvingActive || Boolean(activeUrlError)}
                          iconLeft={
                            !downloading ? (
                              <Download size={16} strokeWidth={1.75} />
                            ) : undefined
                          }
                        >
                          {isResolvingActive
                            ? "准备下载链接…"
                            : downloading
                              ? "下载中…"
                              : "下载到本地"}
                        </Button>
                        <Button
                          variant="anvil"
                          size="md"
                          className="w-full justify-center"
                          onClick={handleCopyLink}
                          disabled={isResolvingActive || Boolean(activeUrlError)}
                          iconLeft={
                            linkCopied ? (
                              <Check size={14} strokeWidth={2} className="text-success" />
                            ) : (
                              <LinkIcon size={14} strokeWidth={1.75} />
                            )
                          }
                        >
                          {linkCopied ? "链接已复制" : "复制下载链接"}
                        </Button>
                        <p className="text-2xs leading-relaxed text-fg-subtle">
                          下载链接为预签名 URL，约 30 分钟后失效。
                        </p>
                      </div>
                    )}

                    {deletable && (
                      <div className={cx("flex justify-end", showActionStack && "mt-3")}>
                        <button
                          type="button"
                          onClick={() => setConfirmOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-fg-subtle transition-colors duration-instant hover:bg-error/10 hover:text-error focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/40"
                        >
                          <Trash2 size={12} strokeWidth={1.75} />
                          {isText ? "删除这段文本" : isAudio ? "删除这段" : isVideo ? "删除这条" : "删除这张"}
                        </button>
                      </div>
                    )}
                  </div>
                )
              }
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    {deletable && (
      <DeleteConfirmDialog
        open={confirmOpen}
        onOpenChange={(o) => {
          setConfirmOpen(o);
          if (!o) deleteMutation.reset();
        }}
        promptExcerpt={prompt}
        modelLabel={provider.label}
        modelId={modelId}
        onConfirm={handleConfirmDelete}
        isPending={deleteMutation.isPending}
        errorMessage={errorMessage}
        isVideo={isVideo}
        isAudio={isAudio}
        isText={isText}
      />
    )}
    </>
  );
}
