import { Check, Clock, Play, Star, UserRound } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { relativeTime } from "../../../lib/relativeTime";
import { ProviderIcon } from "../../../shared/components/forge/ProviderIcon";
import {
  WorkAttributionBadges,
  formatTeamAttributionLabel,
} from "../../../shared/components/forge/WorkAttributionBadges";
import { resolveSwatchColor } from "../../../shared/projectColors";
import { FavoriteStar } from "../../favorites/components/FavoriteStar";
import { getDiscoverCardAspectRatio } from "../galleryLayout";
import { resolveCardSrc } from "../mediaQuality";
import type { DiscoverMediaQualityMode } from "../mediaQuality";
import type { DiscoverItem } from "../types";

/** 图片 hover 高清替换 200ms 意图延迟 —— 0ms 时鼠标扫过一排卡会给路径上每张卡
 * 都排队一个 2-8MB 原图请求,挤占全公司出口带宽(spec 2026-07-07 §2.5)。
 * 200ms 足以区分「扫过」与「驻留」,升级本身有缩略图垫底无闪烁。 */
const HOVER_IMAGE_UPGRADE_DELAY_MS = 200;
/** 视频 hover 预览保留驻留判定 —— 防扫览误触发整段视频加载。 */
const HOVER_VIDEO_PREVIEW_DELAY_MS = 600;

interface Props {
  item: DiscoverItem;
  onOpen: (item: DiscoverItem) => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelected?: (id: string) => void;
  mediaQualityMode?: DiscoverMediaQualityMode;
  /** 首屏(约一屏内)卡片:img 走 eager + fetchpriority=high 抢跑;折叠下维持 lazy。 */
  eagerFirstScreen?: boolean;
}

export const DiscoverCard = memo(function DiscoverCard({
  item,
  onOpen,
  selectionMode = false,
  isSelected = false,
  onToggleSelected,
  mediaQualityMode = "hover-upgrade",
  eagerFirstScreen = false,
}: Props) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  // 卡片首屏 src：单档 900 WebP card preview(省流量模式退 thumb),display_url 兜底。
  const baseSrc = resolveCardSrc(item, mediaQualityMode);
  const [imgSrc, setImgSrc] = useState(baseSrc);
  const [videoThumbFailed, setVideoThumbFailed] = useState(false);
  const [mountHoverImage, setMountHoverImage] = useState(false);
  const [hoverImageReady, setHoverImageReady] = useState(false);
  const [mountHoverVideo, setMountHoverVideo] = useState(false);
  const [hoverVideoReady, setHoverVideoReady] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const isVideo = item.kind === "video";
  // 视频 poster 优先 900 WebP card preview(更清晰),退 thumb。
  const videoPoster = item.card_preview_url ?? item.thumbnail_url;
  const canUpgradeImage =
    mediaQualityMode !== "thumbnail-only" &&
    item.kind === "image" &&
    item.thumbnail_url !== null &&
    imgSrc !== item.display_url;
  const shouldEagerUpgradeImage =
    mediaQualityMode === "eager-upgrade" && canUpgradeImage;
  const handleImgError = useCallback(() => {
    // 高清档失败 → 退 thumb(若有)→ 退原图,一次性切换不循环。
    if (imgSrc === item.card_preview_url && item.thumbnail_url) {
      setImgSrc(item.thumbnail_url);
      return;
    }
    if (imgSrc !== item.display_url) {
      setMountHoverImage(false);
      setHoverImageReady(false);
      setImgSrc(item.display_url);
    }
  }, [imgSrc, item.card_preview_url, item.thumbnail_url, item.display_url]);

  const handlePrimaryMediaLoad = useCallback(() => {
    setMediaLoaded(true);
    if (shouldEagerUpgradeImage) {
      setHoverImageReady(false);
      setMountHoverImage(true);
    }
  }, [shouldEagerUpgradeImage]);

  const cancelHoverTimer = useCallback(() => {
    if (hoverTimerRef.current === null) return;
    window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = null;
  }, []);

  const stopHoverPreview = useCallback(() => {
    cancelHoverTimer();
    videoRef.current?.pause();
    if (mediaQualityMode !== "eager-upgrade") {
      setMountHoverImage(false);
      setHoverImageReady(false);
    }
    setMountHoverVideo(false);
    setHoverVideoReady(false);
  }, [cancelHoverTimer, mediaQualityMode]);

  const handleMouseEnter = useCallback(() => {
    if (hoverTimerRef.current !== null) return;
    const canPreviewImage =
      mediaQualityMode !== "eager-upgrade" && canUpgradeImage && !mountHoverImage;
    const canPreviewVideo =
      mediaQualityMode !== "thumbnail-only" && item.kind === "video" && !mountHoverVideo;
    if (!canPreviewImage && !canPreviewVideo) return;

    const start = () => {
      if (canPreviewImage) {
        setHoverImageReady(false);
        setMountHoverImage(true);
      }
      if (canPreviewVideo) {
        setHoverVideoReady(false);
        setMountHoverVideo(true);
      }
    };
    // 图卡 200ms 意图延迟;视频卡保留 600ms 驻留判定(图/视频互斥,按 kind 取档)
    const delay =
      item.kind === "video"
        ? HOVER_VIDEO_PREVIEW_DELAY_MS
        : HOVER_IMAGE_UPGRADE_DELAY_MS;
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      start();
    }, delay);
  }, [
    canUpgradeImage,
    item.kind,
    mediaQualityMode,
    mountHoverImage,
    mountHoverVideo,
  ]);

  const handleVideoCanPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setHoverVideoReady(true);
    void video.play().catch(() => {
      setHoverVideoReady(false);
    });
  }, []);

  useEffect(() => {
    setImgSrc(baseSrc);
    setVideoThumbFailed(false);
    cancelHoverTimer();
    videoRef.current?.pause();
    setMountHoverImage(false);
    setHoverImageReady(false);
    setMountHoverVideo(false);
    setHoverVideoReady(false);
  }, [item.asset_id, baseSrc, cancelHoverTimer]);

  useEffect(() => {
    if (mediaQualityMode !== "eager-upgrade") {
      setMountHoverImage(false);
      setHoverImageReady(false);
    }
    if (mediaQualityMode === "thumbnail-only") {
      cancelHoverTimer();
      videoRef.current?.pause();
      setMountHoverVideo(false);
      setHoverVideoReady(false);
    }
  }, [cancelHoverTimer, mediaQualityMode]);

  useEffect(() => {
    if (shouldEagerUpgradeImage && mediaLoaded) {
      setHoverImageReady(false);
      setMountHoverImage(true);
    }
  }, [mediaLoaded, shouldEagerUpgradeImage]);

  useLayoutEffect(() => {
    const img = imageRef.current;
    setMediaLoaded(Boolean(img && img.complete && img.naturalWidth > 0));
  }, [
    imgSrc,
    item.asset_id,
    item.kind,
    item.thumbnail_url,
    videoThumbFailed,
  ]);

  useEffect(() => {
    return () => {
      cancelHoverTimer();
      videoRef.current?.pause();
    };
  }, [cancelHoverTimer]);

  const ratio = getDiscoverCardAspectRatio(item);
  const primaryLoading = eagerFirstScreen ? "eager" : "lazy";
  const primaryFetchPriority = eagerFirstScreen ? "high" : undefined;
  const teamAttributionLabel = formatTeamAttributionLabel({
    teamName: item.team_name,
    secondaryTeamName: item.secondary_team_name,
  });
  const teamAttributionColor = item.secondary_team_color ?? item.team_color;
  const mediaClassName =
    "h-full w-full object-cover transition-[opacity,transform] duration-medium ease-enter " +
    "group-hover:scale-[1.025] " +
    (mediaLoaded ? "opacity-100" : "opacity-0");

  return (
    <div
      className="media-frame media-frame--immersive group relative block w-full"
      style={{ aspectRatio: ratio }}
      data-asset-id={item.asset_id}
    >
      {/* 沉浸画廊:静置态零 chrome(无 ring/border/阴影),媒体本身是卡片。
          键盘可达性的 ember focus ring 与多选 ring 保留(功能态,非装饰)。 */}
      <button
        type="button"
        onClick={() => {
          if (selectionMode) {
            onToggleSelected?.(item.asset_id);
            return;
          }
          onOpen(item);
        }}
        onMouseEnter={selectionMode ? undefined : handleMouseEnter}
        onMouseLeave={selectionMode ? undefined : stopHoverPreview}
        className={
          "relative block h-full w-full bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50 " +
          (selectionMode && isSelected
            ? "ring-2 ring-ember-500 ring-offset-2 ring-offset-bg"
            : "")
        }
        aria-label={
          selectionMode
            ? `${isSelected ? "取消选择" : "选择"}「${item.prompt.slice(0, 24)}」`
            : `打开「${item.prompt.slice(0, 24)}」`
        }
        aria-pressed={selectionMode ? isSelected : undefined}
      >
        {item.kind === "image" ? (
          <img
            ref={imageRef}
            src={imgSrc}
            onError={handleImgError}
            onLoad={handlePrimaryMediaLoad}
            loading={primaryLoading}
            fetchPriority={primaryFetchPriority}
            decoding="async"
            alt=""
            role="img"
            className={mediaClassName}
          />
        ) : videoPoster && !videoThumbFailed ? (
          <img
            ref={imageRef}
            src={videoPoster}
            onError={() => setVideoThumbFailed(true)}
            onLoad={handlePrimaryMediaLoad}
            loading={primaryLoading}
            fetchPriority={primaryFetchPriority}
            decoding="async"
            alt=""
            role="img"
            className={mediaClassName}
          />
        ) : (
          <div
            aria-hidden
            className="flex h-full w-full items-center justify-center bg-bg text-[10px] font-medium uppercase tracking-wider text-fg-subtle transition-transform duration-medium ease-enter group-hover:scale-[1.025]"
          >
            VIDEO
          </div>
        )}

        {item.kind === "image" && mountHoverImage && (
          <img
            src={item.display_url}
            onLoad={() => setHoverImageReady(true)}
            onError={stopHoverPreview}
            decoding="async"
            fetchPriority={mediaQualityMode === "eager-upgrade" ? "low" : undefined}
            alt=""
            className={
              "pointer-events-none absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-medium ease-enter group-hover:scale-[1.025] " +
              (hoverImageReady ? "opacity-100" : "opacity-0")
            }
          />
        )}

        {isVideo && mountHoverVideo && (
          <video
            ref={videoRef}
            src={item.display_url}
            poster={videoPoster ?? undefined}
            preload="auto"
            muted
            loop
            playsInline
            onCanPlay={handleVideoCanPlay}
            onError={stopHoverPreview}
            className={
              "pointer-events-none absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-medium ease-enter group-hover:scale-[1.025] " +
              (hoverVideoReady ? "opacity-100" : "opacity-0")
            }
          />
        )}

      {item.category === "digital_human" ? (
        <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-ember-500/30 bg-bg/45 px-2 py-0.5 text-2xs font-medium text-ember-300 shadow-elev-1 backdrop-blur-md transition-opacity duration-instant group-hover:bg-ember-500/15">
          <UserRound size={10} strokeWidth={2} />
          数字人
        </span>
      ) : isVideo ? (
        <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-spark-500/30 bg-bg/45 px-2 py-0.5 text-2xs font-medium text-spark-300 shadow-elev-1 backdrop-blur-md transition-opacity duration-instant group-hover:bg-spark-500/15">
          <Play size={10} fill="currentColor" strokeWidth={0} />
          视频
        </span>
      ) : null}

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
          {isSelected && <Check size={13} strokeWidth={2.5} />}
        </span>
      )}

      <WorkAttributionBadges
        projectName={item.project_name}
        projectColor={item.project_color}
        projectIconUrl={item.project_icon_url}
        teamName={item.team_name}
        teamColor={item.team_color}
        secondaryTeamName={item.secondary_team_name}
        secondaryTeamColor={item.secondary_team_color}
        className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 max-w-[calc(100%-5rem)] transition-opacity duration-instant group-hover:opacity-0"
      />

      {/* hover 信息层:固定深色 scrim + 固定浅字(媒体 chrome 豁免,不跟主题切)。
          模型标识从静置态角标收编进来 —— 静置只剩媒体。 */}
      <div className="media-card-hover-scrim pointer-events-none absolute inset-x-0 bottom-0 translate-y-2 px-3 pb-3 pt-20 text-left opacity-0 backdrop-blur-md backdrop-saturate-150 transition-[transform,opacity] duration-medium ease-move group-hover:translate-y-0 group-hover:opacity-100">
        <p className="line-clamp-2 text-xs leading-relaxed text-white">
          {item.prompt}
        </p>
        <div className="mt-1.5 flex items-center gap-1.5 text-2xs text-white/60">
          <ProviderIcon modelId={item.model_id} size={10} />
          <span className="min-w-0 truncate font-mono">{item.model_id}</span>
        </div>
        {(teamAttributionLabel ?? item.project_name) && (
          <div
            className="mt-1 flex items-center gap-1.5 text-2xs text-white/55"
            data-testid="card-attribution"
          >
            {teamAttributionLabel && (
              <span className="inline-flex items-center gap-1 min-w-0">
                {teamAttributionColor && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: teamAttributionColor }}
                    aria-hidden
                  />
                )}
                <span className="truncate">{teamAttributionLabel}</span>
              </span>
            )}
            {teamAttributionLabel && item.project_name && (
              <span aria-hidden className="shrink-0">/</span>
            )}
            {item.project_name && (
              <span className="inline-flex items-center gap-1 min-w-0">
                {item.project_color && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: resolveSwatchColor(item.project_color) ?? undefined }}
                    aria-hidden
                  />
                )}
                <span className="truncate">{item.project_name}</span>
              </span>
            )}
          </div>
        )}
        <div className="mt-2 flex items-center justify-between gap-2 text-2xs">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            {item.author.avatar_url ? (
              <img
                src={item.author.avatar_url}
                alt=""
                referrerPolicy="no-referrer"
                className="h-4 w-4 rounded-full ring-1 ring-white/15"
              />
            ) : (
              <span aria-hidden className="h-4 w-4 rounded-full bg-white/25" />
            )}
            <span className="truncate font-medium text-white">{item.author.name}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-white/70">
            {item.favorite_count ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-ember-300/90">
                <Star size={10} strokeWidth={1.75} fill="currentColor" />
                <span className="tabular-nums">{item.favorite_count}</span>
              </span>
            ) : null}
            <Clock size={10} strokeWidth={1.75} />
            {relativeTime(item.created_at)}
          </span>
        </div>
      </div>
      </button>
      {!selectionMode && (
        <div className="pointer-events-none absolute right-2.5 top-2.5 z-20">
          <div className="pointer-events-auto">
            <FavoriteStar assetId={item.asset_id} favoriteCount={item.favorite_count} />
          </div>
        </div>
      )}
    </div>
  );
});
