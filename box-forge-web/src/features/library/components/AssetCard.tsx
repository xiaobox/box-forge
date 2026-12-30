import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Eye, FileText, ImageOff, Layers, Star, Trash2, UserRound } from "lucide-react";
import { getAssetDownloadUrl } from "../api";
import { FavoriteStar } from "../../favorites/components/FavoriteStar";
import { ForgeShimmer } from "../../../shared/loading";
import { CanvasSourceTag } from "../../../shared/canvas-source/CanvasSourceTag";
import { canvasSourceText } from "../../../shared/canvas-source/canvasSource";
import {
  ProviderIcon,
  WorkAttributionBadges,
  formatTeamAttributionLabel,
  getProviderMeta,
} from "../../../shared/components/forge";
import { relativeTime } from "../../../lib/relativeTime";
import { formatDuration } from "../../../lib/formatDuration";
import { AssetPreviewModal } from "./AssetPreviewModal";
import { useDeleteAsset } from "../hooks/useDeleteAsset";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";
import { TextCardFace } from "./TextCardFace";
import { TextCopyButton } from "./TextCopyButton";
import { ASSET_URL_QUERY_KEY_PREFIX } from "../queryKeys";
import { ApiError } from "../../../lib/api";
import type { AssetPreview, GenerationKind } from "../../../lib/types";

/** 语音卡面声波 motif —— 静态高度序列，纯装饰（非真实波形分析）。
 *  同款范式见 `AssetPreviewModal.MODAL_AUDIO_WAVEFORM_HEIGHTS`，
 *  这里条数收窄给正方形小卡（Library 网格 tile 远小于弹层预览区宽度）。 */
const AUDIO_CARD_WAVEFORM_HEIGHTS = [30, 55, 40, 78, 48, 92, 58, 36, 70, 44, 62, 32];

function mapDeleteError(err: unknown): string {
  if (err instanceof ApiError && err.status === 404) return "这张作品已不存在，可能已被删除";
  return "删除失败，请稍后再试";
}

/**
 * AssetCard receives primitives instead of the full `Generation` object so
 * React.memo's reference equality check actually keeps cards stable across
 * 8s polling refetches. Same goes for the `getAssetDownloadUrl` query keyed
 * on `assetId`.
 *
 * Click opens an in-page Radix Dialog preview (see AssetPreviewModal) where
 * the user can copy the prompt, copy the download link, or save the file
 * to their local Downloads folder.
 */
interface Props {
  assetId: string;
  /** 所属 generation id；透传给预览 modal 的「再次生成」按钮。 */
  generationId: string;
  modelId: string;
  prompt: string;
  createdAt: string;
  kind: GenerationKind;
  /** 历史 generation 的 raw params dict；预览 modal 在右侧展示「生成参数」+ seed 高亮。
   *  老作品 / mock 模型可能为空,modal 内部自动跳过渲染。 */
  params?: Record<string, unknown> | null;
  /** 默认 true。首页 RecentWorksStrip 传 false 隐藏删除入口 + 预览 modal 删除按钮。 */
  deletable?: boolean;
  /** Generation list 直接返回的轻量预览数据；有它时卡片首屏不再逐张请求 download-url。 */
  assetPreview?: AssetPreview;
  /** 同 generation 的全部 output asset_id 顺序列表(包含本 assetId 自己)。
   *  caller (LibraryPage / RecentWorksStrip) 透传 generation.output_asset_ids;
   *  length > 1 时预览 modal 渲染兄弟图导航(底部 thumb 条 + 左右箭头)。 */
  siblingAssetIds?: string[];
  /** Library 多选模式入参;true 时卡片左上浮现 checkbox,点卡片切选中而非开 modal。 */
  selectionMode?: boolean;
  /** 当前卡片是否处于选中态(仅在 selectionMode=true 时使用)。 */
  isSelected?: boolean;
  /** 卡片被点击/键盘激活时回调;selectionMode=true 时由父组件处理 toggle。 */
  onToggleSelected?: (assetId: string) => void;
  /** 成组视图:同一 generation 的 output 数量。>1 时渲染堆叠装饰 + ×N 角标;
   *  undefined / ≤1 时为普通单卡(零行为变化)。 */
  stackCount?: number;
  /** 卡级 hover 单删垃圾桶是否显示;默认跟随 deletable。成组视图传 false 隐藏卡级
   *  垃圾桶(单删改走 modal 内「删除这张」),但 modal 删除仍由 deletable 决定。 */
  inlineDeletable?: boolean;
  /** 首屏(约一屏内)卡片:img 走 eager + fetchpriority=high 抢跑;折叠下维持 lazy。 */
  eagerFirstScreen?: boolean;
  /** 是否为当前登录用户的作品;默认 true。false 时预览 modal 复用按钮显示「做同款」
   *  而非「再次生成」(管理中心查看他人作品页透传)。 */
  isMine?: boolean;
  /** 媒体框比例；Library 网格用方形（默认），生成页作品流用 16:9。 */
  aspect?: "square" | "video";
  /** 所属 generation 的输入素材 id；文本作品详情展示「输入图片」。 */
  inputAssetIds?: string[];
}

/** 图片 hover 高清替换 200ms 意图延迟 —— 0ms 时鼠标扫过一排卡会给路径上每张卡
 * 都排队一个 2-8MB 原图请求,挤占全公司出口带宽(spec 2026-07-07 §2.5)。
 * 200ms 足以区分「扫过」与「驻留」,升级本身有缩略图垫底无闪烁。 */
const HOVER_IMAGE_UPGRADE_DELAY_MS = 200;
/** 视频 hover 预览保留驻留判定 —— 防扫览误触发整段视频加载。 */
const HOVER_VIDEO_PREVIEW_DELAY_MS = 600;

const AssetCardImpl = ({
  assetId,
  generationId,
  modelId,
  prompt,
  createdAt,
  kind,
  params,
  deletable = true,
  assetPreview,
  siblingAssetIds,
  selectionMode = false,
  isSelected = false,
  onToggleSelected,
  stackCount,
  inlineDeletable,
  eagerFirstScreen = false,
  isMine = true,
  aspect = "square",
  inputAssetIds,
}: Props) => {
  const aspectClass = aspect === "video" ? "aspect-video" : "aspect-square";
  const [downloadRequested, setDownloadRequested] = useState(!assetPreview);
  const { data, isLoading, error } = useQuery({
    queryKey: [...ASSET_URL_QUERY_KEY_PREFIX, assetId],
    queryFn: () => getAssetDownloadUrl(assetId),
    enabled: downloadRequested,
    staleTime: 30 * 60 * 1000,
  });

  const [open, setOpen] = useState(false);
  // Deferred unmount:open 切回 false 后 ~220ms 才卸 modal,让 radix Dialog 的
  // animate-out 关闭动画跑完。零开销:首次 click 前 false,modal 子树根本不进入 React 树。
  // 之前是无条件 mount AssetPreviewModal,每张卡都常驻 ~6 个 useState + useDeleteAsset
  // 订阅;长 library 翻几页就是几百个 idle hook。条件 mount 后只有当前打开的那张卡才挂。
  const [shouldMountModal, setShouldMountModal] = useState(false);

  // Declared unconditionally (before early returns) so hook count is stable.
  // undefined = "not overridden"; null = preview failed while full URL is still loading.
  const [imgSrcOverride, setImgSrcOverride] = useState<string | null | undefined>(undefined);
  // Terminal 失败态:download_url 兜底也加载失败(预签名过期 / asset 已删)。
  // 必须独立于 imgSrcOverride —— 旧实现此时设 null,被下方回填 effect 立刻设回
  // download_url,img 反复重挂同一失败 src,每张坏卡无限重试请求。
  const [imgFailed, setImgFailed] = useState(false);
  const handleImgError = useCallback(() => {
    if (data?.download_url && imgSrcOverride !== data.download_url) {
      setImgSrcOverride(data.download_url);
      return;
    }
    if (data?.download_url) {
      setImgFailed(true);
      return;
    }
    setDownloadRequested(true);
    setImgSrcOverride(null);
  }, [data?.download_url, imgSrcOverride]);
  const [videoThumbFailed, setVideoThumbFailed] = useState(false);
  const [hoverIntentReady, setHoverIntentReady] = useState(false);
  const [hoverImageReady, setHoverImageReady] = useState(false);
  const [hoverVideoReady, setHoverVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hoverPreviewTimerRef = useRef<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 同上:卸下 DeleteConfirmDialog 也延后,让关闭动画跑完
  const [shouldMountConfirm, setShouldMountConfirm] = useState(false);
  const deleteMutation = useDeleteAsset();
  // 文本分支最先判定：assetPreview 缺失时，isVideo 的兜底 `kind !== "text_to_image"`
  // 会把 text_generation / text_to_speech 误判成视频。
  const isText =
    assetPreview?.kind === "text" || (!assetPreview && kind === "text_generation");
  const isAudio =
    !isText &&
    (assetPreview?.kind === "audio" || (!assetPreview && kind === "text_to_speech"));
  const isVideo =
    !isText &&
    !isAudio &&
    (assetPreview?.kind === "video" ||
      Boolean(data?.download_url.includes(".mp4")) ||
      (!assetPreview && kind !== "text_to_image"));
  const durationSeconds = assetPreview?.duration_seconds ?? data?.duration_seconds ?? null;

  // 跟随 open / confirmOpen 控制 shouldMount* 标志:
  //   open=true   → 立刻挂载子树(modal 等动画 keyframes)
  //   open=false  → 延迟 220ms 卸,radix Dialog 的 data-[state=closed]:animate-out
  //                 (animationDuration 默认 180ms),留点裕量保证用户看到淡出再消失
  useEffect(() => {
    if (open) {
      setShouldMountModal(true);
      return;
    }
    if (!shouldMountModal) return;
    const t = window.setTimeout(() => setShouldMountModal(false), 220);
    return () => window.clearTimeout(t);
  }, [open, shouldMountModal]);

  useEffect(() => {
    if (confirmOpen) {
      setShouldMountConfirm(true);
      return;
    }
    if (!shouldMountConfirm) return;
    const t = window.setTimeout(() => setShouldMountConfirm(false), 220);
    return () => window.clearTimeout(t);
  }, [confirmOpen, shouldMountConfirm]);

  const clearHoverPreviewTimer = useCallback(() => {
    if (hoverPreviewTimerRef.current === null) return;
    window.clearTimeout(hoverPreviewTimerRef.current);
    hoverPreviewTimerRef.current = null;
  }, []);

  const stopHoverPreview = useCallback(() => {
    clearHoverPreviewTimer();
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
    }
    setHoverIntentReady(false);
    setHoverImageReady(false);
    setHoverVideoReady(false);
  }, [clearHoverPreviewTimer]);

  useEffect(() => {
    return () => {
      clearHoverPreviewTimer();
      videoRef.current?.pause();
    };
  }, [clearHoverPreviewTimer]);

  useEffect(() => {
    setVideoThumbFailed(false);
    stopHoverPreview();
  }, [
    assetId,
    assetPreview?.preview_url,
    assetPreview?.thumbnail_url,
    stopHoverPreview,
  ]);

  useEffect(() => {
    if (imgSrcOverride === null && data?.download_url) {
      setImgSrcOverride(data.download_url);
    }
  }, [data?.download_url, imgSrcOverride]);

  const handleHoverEnter = useCallback(() => {
    setDownloadRequested(true);
    if (hoverIntentReady || hoverPreviewTimerRef.current !== null) return;
    const arm = () => {
      setHoverImageReady(false);
      setHoverVideoReady(false);
      setHoverIntentReady(true);
    };
    // 图片 200ms 意图延迟;视频保留 600ms 驻留判定防误触加载
    hoverPreviewTimerRef.current = window.setTimeout(() => {
      hoverPreviewTimerRef.current = null;
      arm();
    }, isVideo ? HOVER_VIDEO_PREVIEW_DELAY_MS : HOVER_IMAGE_UPGRADE_DELAY_MS);
  }, [hoverIntentReady, isVideo]);

  const handleHoverLeave = useCallback(() => {
    stopHoverPreview();
  }, [stopHoverPreview]);

  const handleVideoCanPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setHoverVideoReady(true);
    void video.play().catch(() => {
      setHoverVideoReady(false);
    });
  }, []);

  const handleHoverPreviewError = useCallback(() => {
    stopHoverPreview();
  }, [stopHoverPreview]);

  function handleConfirmDelete() {
    deleteMutation.mutate(assetId, {
      onSuccess: () => setConfirmOpen(false),
    });
  }

  const errorMessage = deleteMutation.isError
    ? mapDeleteError(deleteMutation.error)
    : undefined;

  // 卡片首屏优先 900 WebP card preview(无 srcset);assetPreview 命中时此前其实在拉
  // 400 thumb(preview_url),现升级为 card。两个来源(list 预览 / 按需 download-url)都取 card。
  const previewUrl =
    assetPreview?.card_preview_url ??
    assetPreview?.preview_url ??
    data?.card_preview_url ??
    data?.thumbnail_url ??
    data?.download_url ??
    null;
  const thumbnailUrl =
    assetPreview?.card_preview_url ??
    assetPreview?.thumbnail_url ??
    data?.card_preview_url ??
    data?.thumbnail_url ??
    null;
  const fullUrl = data?.download_url ?? null;

  if (!assetPreview && isLoading) {
    return <ForgeShimmer className={aspectClass + " rounded-xl"} />;
  }

  if (!assetPreview && (error || !data)) {
    return (
      <div
        className={
          "flex items-center justify-center rounded-xl border border-error/40 bg-error/5 px-2 text-center text-xs text-error " +
          aspectClass
        }
      >
        加载失败
      </div>
    );
  }

  const isDigitalHuman = kind === "digital_human";
  const kindLabel = isText ? "文本" : isDigitalHuman ? "数字人" : isAudio ? "语音" : isVideo ? "视频" : "图像";
  const provider = getProviderMeta(modelId);
  const resolvedImgSrc = imgSrcOverride === undefined ? previewUrl : imgSrcOverride;
  const primaryLoading = eagerFirstScreen ? "eager" : "lazy";
  const primaryFetchPriority = eagerFirstScreen ? "high" : undefined;
  const modalUrl = fullUrl ?? (isVideo ? "" : previewUrl ?? "");
  const isResolvingDownloadUrl = downloadRequested && !fullUrl;
  const hasDownloadError = Boolean(error) && downloadRequested && !fullUrl;
  const stacked = stackCount !== undefined && stackCount > 1;
  const showInlineTrash = inlineDeletable ?? deletable;
  const favoriteCount = assetPreview?.favorite_count ?? 0;
  const modalTeamName = formatTeamAttributionLabel({
    teamName: assetPreview?.team_name,
    secondaryTeamName: assetPreview?.secondary_team_name,
  });
  const modalTeamColor =
    assetPreview?.secondary_team_color ?? assetPreview?.team_color ?? null;
  const showHoverImage =
    !isVideo &&
    hoverIntentReady &&
    Boolean(fullUrl) &&
    Boolean(resolvedImgSrc) &&
    resolvedImgSrc !== fullUrl;
  const showHoverVideo = isVideo && hoverIntentReady && Boolean(fullUrl);
  const charCountLabel =
    isText && typeof assetPreview?.char_count === "number"
      ? `${assetPreview.char_count.toLocaleString("zh-CN")} 字`
      : null;
  // 卡片是带名称的按钮，读屏只念名称：字数与画布来源都拼进名称
  const cardLabelSuffix = [
    charCountLabel,
    assetPreview?.canvas_ref ? canvasSourceText(assetPreview.canvas_ref) : null,
  ]
    .filter(Boolean)
    .map((part) => ` · ${part}`)
    .join("");
  const sourceTag = assetPreview?.canvas_ref ? (
    <CanvasSourceTag source={assetPreview.canvas_ref} />
  ) : null;

  const cardFrame = (
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (selectionMode) {
            onToggleSelected?.(assetId);
            return;
          }
          if (!isText) setDownloadRequested(true);
          setOpen(true);
        }}
        onMouseEnter={isText ? undefined : handleHoverEnter}
        onMouseLeave={handleHoverLeave}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (selectionMode) {
              onToggleSelected?.(assetId);
              return;
            }
            if (!isText) setDownloadRequested(true);
            setOpen(true);
          }
        }}
        className={
          "media-frame group relative w-full cursor-pointer bg-bg shadow-elev-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50 " +
          aspectClass +
          " " +
          (selectionMode && isSelected ? "ring-2 ring-ember-500 ring-offset-2 ring-offset-bg" : "")
        }
        aria-label={
          selectionMode
            ? `${isSelected ? "取消选择" : "选择"} ${provider.label} 生成的${kindLabel}${cardLabelSuffix}`
            : `查看 ${provider.label} 生成的${kindLabel}${cardLabelSuffix}`
        }
        aria-pressed={selectionMode ? isSelected : undefined}
      >
        {isText ? (
          <TextCardFace
            excerpt={assetPreview?.text_excerpt ?? ""}
            footer={
              // 只排「项目 + 画布来源 + 字数」一行，不显示团队：文本卡只出现在我的作品与管理中心用户
              // 作品页，都是同一个人的作品、团队相同且页头已显示（详情弹层归属里仍有团队）。
              <div
                data-testid="text-card-footer"
                className="transition-opacity duration-instant group-hover:opacity-0"
              >
                <WorkAttributionBadges
                  singleLine
                  projectName={assetPreview?.project_name}
                  projectColor={assetPreview?.project_color}
                  projectIconUrl={assetPreview?.project_icon_url}
                  trailing={
                    sourceTag || charCountLabel ? (
                      <span className="inline-flex items-center gap-1">
                        {sourceTag}
                        {charCountLabel ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-transparent bg-bg/60 px-2 py-0.5 font-mono text-2xs tabular-nums text-fg-muted backdrop-blur-md">
                            <FileText size={10} strokeWidth={1.75} />
                            {charCountLabel}
                          </span>
                        ) : null}
                      </span>
                    ) : undefined
                  }
                />
              </div>
            }
          />
        ) : isAudio ? (
          <div
            aria-hidden
            className="flex h-full w-full items-end justify-center gap-[3px] rounded-[inherit] bg-surface-2 px-6 pb-20 pt-10 transition-transform duration-medium ease-enter group-hover:scale-[1.04]"
          >
            {AUDIO_CARD_WAVEFORM_HEIGHTS.map((h, i) => (
              <span
                key={i}
                className="w-1 shrink-0 rounded-t-sm bg-spark-500/45"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        ) : isVideo && thumbnailUrl && !videoThumbFailed ? (
          <img
            src={thumbnailUrl}
            onError={() => setVideoThumbFailed(true)}
            alt="asset"
            loading={primaryLoading}
            fetchPriority={primaryFetchPriority}
            decoding="async"
            className="block h-full w-full rounded-[inherit] object-cover transition-transform duration-medium ease-enter group-hover:scale-[1.04]"
          />
        ) : isVideo ? (
          <div
            aria-hidden
            className="flex h-full w-full items-center justify-center rounded-[inherit] bg-bg text-[10px] font-medium uppercase tracking-wider text-fg-subtle transition-transform duration-medium ease-enter group-hover:scale-[1.04]"
          >
            VIDEO
          </div>
        ) : imgFailed ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 rounded-[inherit] bg-bg text-fg-subtle">
            <ImageOff size={18} strokeWidth={1.5} />
            <span className="text-2xs">图片加载失败</span>
          </div>
        ) : resolvedImgSrc ? (
          <img
            src={resolvedImgSrc}
            onError={handleImgError}
            alt="asset"
            loading={primaryLoading}
            fetchPriority={primaryFetchPriority}
            decoding="async"
            className="block h-full w-full rounded-[inherit] object-cover transition-transform duration-medium ease-enter group-hover:scale-[1.04]"
          />
        ) : (
          <ForgeShimmer className="h-full w-full rounded-[inherit]" />
        )}

        {showHoverImage && (
          <img
            src={fullUrl ?? undefined}
            onLoad={() => setHoverImageReady(true)}
            onError={handleHoverPreviewError}
            alt=""
            decoding="async"
            className={
              "pointer-events-none absolute inset-0 h-full w-full rounded-[inherit] object-cover transition-[opacity,transform] duration-medium ease-enter group-hover:scale-[1.04] " +
              (hoverImageReady ? "opacity-100" : "opacity-0")
            }
          />
        )}

        {showHoverVideo && (
          <video
            ref={videoRef}
            src={fullUrl ?? undefined}
            poster={thumbnailUrl ?? undefined}
            className={
              "pointer-events-none absolute inset-0 h-full w-full rounded-[inherit] object-cover transition-[opacity,transform] duration-medium ease-enter group-hover:scale-[1.04] " +
              (hoverVideoReady ? "opacity-100" : "opacity-0")
            }
            muted
            loop
            playsInline
            preload="auto"
            onCanPlay={handleVideoCanPlay}
            onError={handleHoverPreviewError}
          />
        )}

        {/* Always-visible kind badge — top-left */}
        {isDigitalHuman ? (
          <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-ember-500/30 bg-bg/45 px-2 py-0.5 text-2xs font-medium text-ember-300 backdrop-blur-md transition-colors duration-instant group-hover:bg-ember-500/15">
            <UserRound size={10} strokeWidth={2} />
            数字人
          </span>
        ) : isText ? (
          <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-border bg-bg/70 px-2 py-0.5 text-2xs font-medium text-fg-muted backdrop-blur-md">
            <FileText size={10} strokeWidth={2} />
            文本
          </span>
        ) : (
          <span
            className={
              "pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium uppercase tracking-wider backdrop-blur-md " +
              (isVideo || isAudio
                ? "border-spark-500/30 bg-spark-500/15 text-spark-300"
                : "border-ember-500/30 bg-ember-500/15 text-ember-300")
            }
          >
            {kindLabel}
          </span>
        )}

        {/* Brand stamp — top-right; fades out on hover to make room for the trash slot。
            选择态若有收藏角标则让位（同一角只放一个信息，收藏对删除决策更关键）。 */}
        {!(selectionMode && favoriteCount > 0) && (
          <span className="pointer-events-none absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-bg/60 opacity-100 backdrop-blur-md transition-opacity duration-instant group-hover:opacity-0">
            <ProviderIcon modelId={modelId} size={11} />
          </span>
        )}

        {/* 选择态右上操作簇被隐藏后,卡面会丢失收藏痕迹 → 多选删除容易误删已收藏
            作品。这里补一枚非交互的常驻星标角标(计数含同事的收藏)。 */}
        {selectionMode && favoriteCount > 0 && (
          <span
            data-testid="selection-favorited-badge"
            className="pointer-events-none absolute right-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-ember-500/45 bg-ember-500/20 px-2 py-0.5 text-2xs font-medium text-ember-text backdrop-blur-md"
          >
            <Star size={10} strokeWidth={1.75} fill="currentColor" />
            <span className="tabular-nums">{favoriteCount}</span>
          </span>
        )}

        {kind === "image_to_video" && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 rounded bg-spark-500/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-spark-500">
            i2v
          </span>
        )}

        {/* 文本卡的归属与字数排在卡面纵向流里（TextCardFace 的 footer），这里不再叠放。 */}
        {isAudio ? (
          <div
            data-testid="audio-card-footer"
            className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-10 flex flex-col items-start gap-1.5 transition-opacity duration-instant group-hover:opacity-0"
          >
            <WorkAttributionBadges
              projectName={assetPreview?.project_name}
              projectColor={assetPreview?.project_color}
              projectIconUrl={assetPreview?.project_icon_url}
              teamName={assetPreview?.team_name}
              teamColor={assetPreview?.team_color}
              secondaryTeamName={assetPreview?.secondary_team_name}
              secondaryTeamColor={assetPreview?.secondary_team_color}
              trailing={sourceTag ?? undefined}
            />
            <span className="inline-flex items-center gap-1 rounded-full bg-bg/60 px-2 py-0.5 font-mono text-2xs tabular-nums text-fg-muted backdrop-blur-md">
              <Clock size={10} strokeWidth={1.75} />
              {formatDuration(durationSeconds)}
            </span>
          </div>
        ) : isText ? null : (
          <WorkAttributionBadges
            projectName={assetPreview?.project_name}
            projectColor={assetPreview?.project_color}
            projectIconUrl={assetPreview?.project_icon_url}
            teamName={assetPreview?.team_name}
            teamColor={assetPreview?.team_color}
            secondaryTeamName={assetPreview?.secondary_team_name}
            secondaryTeamColor={assetPreview?.secondary_team_color}
            trailing={sourceTag ?? undefined}
            className={
              "pointer-events-none absolute left-2.5 z-10 max-w-[calc(100%-5rem)] transition-opacity duration-instant group-hover:opacity-0 " +
              (kind === "image_to_video" ? "bottom-7" : "bottom-2.5")
            }
          />
        )}

        {/* ×N 集合角标:静态展示「这是一摞 N 张」。hover 时信息面板从底部升起、
            其「点击查看」CTA 也在右下,会和角标撞 → hover 时让角标淡出让位。 */}
        {stacked && (
          <span className="pointer-events-none absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full border border-ember-500/40 bg-ember-500/15 px-2 py-0.5 text-[10px] font-semibold tabular text-ember-300 shadow-elev-1 backdrop-blur-md transition-opacity duration-instant group-hover:opacity-0">
            <Layers size={11} strokeWidth={2} />
            ×{stackCount}
          </span>
        )}

        <div className="media-card-hover-glass pointer-events-none absolute inset-x-0 bottom-0 translate-y-2 px-3 pb-3 pt-16 text-left opacity-0 backdrop-blur-md backdrop-saturate-150 transition-[transform,opacity] duration-medium ease-move group-hover:translate-y-0 group-hover:opacity-100">
          <p className="line-clamp-3 text-xs leading-relaxed text-fg">
            {prompt}
          </p>
          <div className="mt-3 flex items-center justify-between gap-2 text-2xs">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <ProviderIcon modelId={modelId} size={11} />
              <span className="truncate font-medium text-fg">
                {provider.label}
              </span>
              <span className="text-fg-subtle/60">·</span>
              <span className="truncate font-mono text-fg-muted">
                {modelId}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-2">
              {favoriteCount > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 text-ember-text/90">
                  <Star size={10} strokeWidth={1.75} fill="currentColor" />
                  <span className="tabular-nums">{favoriteCount}</span>
                </span>
              )}
              <span className="inline-flex shrink-0 items-center gap-1 text-fg-subtle">
                <Clock size={10} strokeWidth={1.75} />
                {relativeTime(createdAt)}
              </span>
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-end gap-1 text-2xs font-medium text-ember-text">
            <Eye size={11} strokeWidth={1.75} />
            <span>{isText ? "点击查看全文" : "点击查看 / 下载"}</span>
          </div>
        </div>

        {/* 右上操作簇:收藏星标(常驻入口) + hover trash 单删。选择态:左上 checkbox
            标识 + 整簇隐藏。成组视图(inlineDeletable=false)隐藏卡级垃圾桶,单删走 modal。
            语音 / 文本卡不接收藏功能,隐藏星标;文本卡换成「复制全文」。 */}
        {!selectionMode && (
          <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1.5">
            {!isAudio && !isText && <FavoriteStar assetId={assetId} favoriteCount={favoriteCount} />}
            {isText && <TextCopyButton assetId={assetId} />}
            {showInlineTrash && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmOpen(true);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                aria-label={
                  isText ? "删除这段文本" : isAudio ? "删除这段" : isVideo ? "删除这条" : "删除这张"
                }
                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-bg/60 text-fg-muted opacity-0 backdrop-blur-md transition-[background,color,opacity] duration-instant ease-move hover:bg-error/20 hover:text-error focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/40 group-hover:opacity-100"
              >
                <Trash2 size={11} strokeWidth={1.85} />
              </button>
            )}
          </div>
        )}

        {selectionMode && (
          <span
            aria-hidden
            className={
              "absolute left-2.5 top-2.5 z-20 inline-flex h-5 w-5 items-center justify-center rounded-md border-2 backdrop-blur-md transition-colors duration-instant " +
              (isSelected
                ? "border-ember-500 bg-ember-500 text-fg-on-ember"
                : "border-fg-subtle/70 bg-bg/60")
            }
          >
            {isSelected && (
              <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <path d="M3.5 8.5L7 12l5.5-7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
        )}
      </div>
  );

  return (
    <>
      {stacked ? (
        <div className="group/stack relative">
          {/* 背后叠的是这组里**真实的兄弟图缩略图**:封面在最上,背后最多露出 3 张
              真图的边(层数随张数增长 → 越多越像高一摞)。规整阶梯偏移(8/16/24px,
              不旋转)、越深越暗(opacity)拉开层次;探出 ≤24px 收在 grid gap-8(32px)
              内不压邻卡;hover 微微散开。DOM 倒序(深层在前=画在底),封面最后画在最上。
              注:成组单元格已去掉 content-visibility,否则 contain:paint 会裁掉探出层。 */}
          {siblingAssetIds && siblingAssetIds.length >= 4 && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 translate-x-[24px] translate-y-[24px] overflow-hidden rounded-xl border border-border-strong opacity-[0.78] shadow-elev-1 transition-transform duration-medium ease-enter group-hover/stack:translate-x-[27px] group-hover/stack:translate-y-[27px]"
            >
              <img
                src={`/api/v1/assets/${siblingAssetIds[3]}/thumb`}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          )}
          {siblingAssetIds && siblingAssetIds.length >= 3 && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 translate-x-[16px] translate-y-[16px] overflow-hidden rounded-xl border border-border-strong opacity-[0.87] shadow-elev-1 transition-transform duration-medium ease-enter group-hover/stack:translate-x-[19px] group-hover/stack:translate-y-[19px]"
            >
              <img
                src={`/api/v1/assets/${siblingAssetIds[2]}/thumb`}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          )}
          {siblingAssetIds && siblingAssetIds.length >= 2 && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 translate-x-[8px] translate-y-[8px] overflow-hidden rounded-xl border border-border-strong opacity-95 shadow-elev-1 transition-transform duration-medium ease-enter group-hover/stack:translate-x-[10px] group-hover/stack:translate-y-[10px]"
            >
              <img
                src={`/api/v1/assets/${siblingAssetIds[1]}/thumb`}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          )}
          {cardFrame}
        </div>
      ) : (
        cardFrame
      )}

      {shouldMountModal && (
        <AssetPreviewModal
          open={open}
          onOpenChange={setOpen}
          url={modalUrl}
          thumbnailUrl={thumbnailUrl}
          isVideo={isVideo}
          assetId={assetId}
          modelId={modelId}
          prompt={prompt}
          createdAt={createdAt}
          generationId={generationId}
          kind={kind}
          params={params}
          deletable={deletable}
          isMine={isMine}
          isResolvingUrl={isResolvingDownloadUrl}
          urlError={hasDownloadError ? "下载链接加载失败，请稍后重试" : null}
          siblingAssetIds={siblingAssetIds}
          favoriteCount={favoriteCount}
          durationSeconds={durationSeconds}
          inputAssetIds={inputAssetIds}
          textExcerpt={assetPreview?.text_excerpt ?? null}
          charCount={assetPreview?.char_count ?? null}
          canvasRef={assetPreview?.canvas_ref ?? null}
          project={
            assetPreview?.project_name
              ? {
                  id: assetPreview.project_id ?? undefined,
                  name: assetPreview.project_name,
                  color: assetPreview.project_color ?? null,
                  iconUrl: assetPreview.project_icon_url ?? null,
                }
              : null
          }
          team={
            modalTeamName
              ? { name: modalTeamName, color: modalTeamColor }
              : null
          }
        />
      )}

      {deletable && shouldMountConfirm && (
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
};

export const AssetCard = memo(AssetCardImpl);
