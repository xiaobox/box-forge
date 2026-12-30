import { useExternalAssetSource } from "./externalAssetSource";
import { useReferenceImageMetadata } from "../../../shared/hooks/useReferenceImageMetadata";
import { useStore } from "@xyflow/react";
import { AudioLines, CircleAlert, FileX, ImageOff, Pause, Play, VolumeX } from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Skeleton } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { formatDuration } from "../../../lib/formatDuration";
import { clampedRatio } from "../lib/mediaRatio";
import type { CanvasAssetPreview, Media } from "../types";
import { useAssetPreviewStatus, useRefreshAssetPreview } from "./assetPreviewsContext";
import { KeepMediaAtLowZoomContext } from "./mediaPreviewZoomContext";

/** 缩到这以下，卡片里的图片、视频封面换成色块（spec §9.3 性能：PoC 降级方案）。 */
export const LOW_ZOOM = 0.35;
export const VIDEO_HOVER_MS = 600;

function useLowZoom(enabled: boolean): boolean {
  const keepMedia = useContext(KeepMediaAtLowZoomContext);
  return useStore((s) => enabled && !keepMedia && s.transform[2] < LOW_ZOOM);
}

function Unavailable() {
  return (
    <div className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-fg-subtle/40 px-3 py-3 text-center text-xs text-fg-muted">
      <CircleAlert size={14} strokeWidth={1.75} className="text-fg-subtle" aria-hidden />
      作品已删除或不可访问
    </div>
  );
}

/** 还没有预览时占位的形状：按节点自己记的媒体类型，与取到之后的卡片大致同高，卡片不跳。 */
type PlaceholderShape = "visual" | "audio" | "text";

function placeholderShape(media: Media | null | undefined): PlaceholderShape {
  if (media === "audio") return "audio";
  if (media === "text") return "text";
  return "visual";
}

function LoadingPlaceholder({ shape }: { shape: PlaceholderShape }) {
  return (
    <div role="status" aria-label="素材加载中" data-placeholder={shape}>
      {shape === "text" ? (
        <div className="space-y-2 py-1">
          <Skeleton className="h-3.5 w-full rounded-sm" />
          <Skeleton className="h-3.5 w-11/12 rounded-sm" />
          <Skeleton className="h-3.5 w-3/5 rounded-sm" />
        </div>
      ) : (
        <Skeleton className={cx("w-full rounded-md", shape === "audio" ? "h-11" : "aspect-video")} />
      )}
    </div>
  );
}

const FAILED_ICON = { visual: ImageOff, audio: VolumeX, text: FileX } as const;

/** 这一批预览没取到：安静的静态色块（原因与「重试」在画布顶部说一次，不在每张卡片上重复）。 */
function FetchFailedPlaceholder({ shape }: { shape: PlaceholderShape }) {
  const Icon = FAILED_ICON[shape];
  return (
    <div
      role="img"
      aria-label="预览没取到"
      data-placeholder={shape}
      className={cx(
        "flex w-full items-center justify-center rounded-md bg-surface-2 text-fg-subtle",
        shape === "audio" ? "h-11" : shape === "text" ? "h-16" : "aspect-video",
      )}
    >
      <Icon size={16} strokeWidth={1.75} aria-hidden />
    </div>
  );
}

function ColorBlock() {
  return <div aria-hidden className="h-full w-full bg-surface-3/70" />;
}

function LoadFailed() {
  return (
    <div role="img" aria-label="预览没加载出来" className="flex h-full w-full items-center justify-center text-fg-subtle">
      <ImageOff size={16} strokeWidth={1.75} aria-hidden />
    </div>
  );
}

interface NaturalSize {
  width: number;
  height: number;
}

/** 浮层里限高：竖图 / 视频不把 360 宽的浮层撑到整屏高，限高后按原比例居中，两边用 surface-2 留边。 */
const CAPPED = "mx-auto max-h-56";

interface VisualProps {
  preview: CanvasAssetPreview;
  degrade: boolean;
  capped: boolean;
}

function TiffImagePreview(props: VisualProps) {
  const source = useExternalAssetSource();
  const check = useReferenceImageMetadata(props.preview.asset_id, "image/tiff", undefined, source?.imageMetadataSource);
  if (check.error || !check.metadata) return <div role="status" className="rounded-md bg-surface-2 p-3 text-xs text-fg-muted">{check.error ?? "正在检查参考图…"}{check.canRetry && <button type="button" className="ml-2 text-ember-text" onClick={() => void check.retry()}>重新检查</button>}</div>;
  const metadata = check.metadata;
  return <ImagePreview {...props} preview={{...props.preview,width:metadata.width,height:metadata.height,card_url:metadata.preview_data_url,thumb_url:null,media_url:metadata.preview_data_url}} />;
}

function ImagePreview({ preview, degrade, capped }: VisualProps) {
  const low = useLowZoom(degrade);
  const refresh = useRefreshAssetPreview();
  const [failures, setFailures] = useState(0);
  // 上传时没读到尺寸的图：加载后按图片实际尺寸定比例
  const [natural, setNatural] = useState<NaturalSize | null>(null);
  const knownSize = !!preview.width && !!preview.height;
  // 卡片图 > 缩略图 > 原图（上传的图没有派生图，后端只给原图的同源地址）
  const sources = [preview.card_url, preview.thumb_url, preview.media_url].filter((src): src is string => !!src);
  const src = sources[failures];
  const ratio = knownSize ? clampedRatio(preview.width, preview.height) : clampedRatio(natural?.width, natural?.height);
  return (
    <div className={cx("overflow-hidden rounded-md bg-surface-2", capped && CAPPED)} style={{ aspectRatio: ratio }}>
      {low ? (
        <ColorBlock />
      ) : src ? (
        <img
          src={src}
          alt={preview.name ?? ""}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={
            knownSize
              ? undefined
              : (event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
          }
          onError={() => {
            // 卡片图、缩略图是同源固定地址；只有原图地址是会过期的签名地址
            if (src === preview.media_url) refresh(preview.asset_id);
            setFailures((n) => n + 1);
          }}
          className="h-full w-full object-contain"
        />
      ) : (
        <LoadFailed />
      )}
    </div>
  );
}

type Trigger = "hover" | "focus";

function VideoPreview({ preview, degrade, capped }: VisualProps) {
  const low = useLowZoom(degrade);
  const refresh = useRefreshAssetPreview();
  const frame = useRef<HTMLDivElement>(null);
  // 悬停与键盘聚焦到卡片（focus-visible）都算「想看」：任一还在就继续播，都没了才停
  const triggers = useRef<Record<Trigger, boolean>>({ hover: false, focus: false });
  const [active, setActive] = useState(false);
  const [playing, setPlaying] = useState(false);
  const toggle = useCallback((trigger: Trigger, on: boolean) => {
    triggers.current[trigger] = on;
    const next = triggers.current.hover || triggers.current.focus;
    setActive(next);
    if (!next) setPlaying(false);
  }, []);
  useEffect(() => {
    // 聚焦的是节点外层（React Flow 的节点可以 Tab 到）；鼠标点选带来的聚焦不算，只认键盘
    const node = frame.current?.closest<HTMLElement>(".react-flow__node");
    if (!node) return;
    const onFocus = (event: FocusEvent) => {
      if (event.target === node && node.matches(":focus-visible")) toggle("focus", true);
    };
    const onBlur = (event: FocusEvent) => {
      if (event.target === node) toggle("focus", false);
    };
    node.addEventListener("focus", onFocus);
    node.addEventListener("blur", onBlur);
    return () => {
      node.removeEventListener("focus", onFocus);
      node.removeEventListener("blur", onBlur);
    };
  }, [toggle]);
  useEffect(() => {
    if (!active || !preview.media_url) return;
    const timer = window.setTimeout(() => setPlaying(true), VIDEO_HOVER_MS);
    return () => window.clearTimeout(timer);
  }, [active, preview.media_url]);
  const poster = preview.card_url ?? preview.thumb_url ?? undefined;
  // 上传的视频没有派生的卡片图 / 缩略图（浏览器直传存储，后端不经手）：挂一个只读元数据的静音 <video>，定在 0.1 秒
  // 当静态封面，不自动播放、不出声。只有视口里的卡片会挂（画布只渲染视口内的节点），缩得很小时换色块。
  const [stillFailedUrl, setStillFailedUrl] = useState<string | null>(null);
  const stillSrc = !poster && preview.media_url && stillFailedUrl !== preview.media_url ? `${preview.media_url}#t=0.1` : null;
  // 播放出错、画布也没去重签（文件本身读不出）：这个地址不再挂播放器，退回封面，没有封面就说没加载出来
  const [playFailedUrl, setPlayFailedUrl] = useState<string | null>(null);
  const playFailed = !!preview.media_url && playFailedUrl === preview.media_url;
  const showPlayer = playing && !playFailed;
  const broken = playFailed && !poster;
  return (
    <div
      ref={frame}
      className={cx("relative overflow-hidden rounded-md bg-surface-2", capped && CAPPED)}
      style={{ aspectRatio: clampedRatio(preview.width, preview.height) }}
      onMouseEnter={() => toggle("hover", true)}
      onMouseLeave={() => toggle("hover", false)}
    >
      {low ? (
        <ColorBlock />
      ) : showPlayer ? (
        <video
          src={preview.media_url ?? undefined}
          poster={poster}
          muted
          playsInline
          autoPlay
          loop
          // 播放地址是约 1 小时有效的签名地址：出错时请画布重签，新地址到了原地接着播
          onError={() => {
            if (!refresh(preview.asset_id)) setPlayFailedUrl(preview.media_url ?? null);
          }}
          className="h-full w-full object-contain"
        />
      ) : poster ? (
        <img
          src={poster}
          alt={preview.name ?? ""}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-contain"
        />
      ) : broken ? (
        <LoadFailed />
      ) : stillSrc ? (
        <video
          src={stillSrc}
          preload="metadata"
          muted
          playsInline
          aria-hidden
          tabIndex={-1}
          // 签名地址过期：请画布重签，新地址到了重新取首帧；画布没去重签（文件本身读不出）就不再挂，只留播放图标
          onError={() => {
            if (!refresh(preview.asset_id)) setStillFailedUrl(preview.media_url ?? null);
          }}
          className="pointer-events-none h-full w-full object-contain"
        />
      ) : null}
      {/* 播放失败过的视频不再放播放图标：悬停不会再播，别暗示能播 */}
      {!showPlayer && !low && !playFailed && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-bg/80 text-fg shadow-elev-1">
            <Play size={14} strokeWidth={2} className="translate-x-px" />
          </span>
        </span>
      )}
      {preview.duration_seconds != null && !low && (
        // 不加 backdrop-blur：画布平移时每帧都要重算模糊，素材多了会掉帧
        <span className="tabular absolute bottom-1.5 right-1.5 rounded-sm bg-bg/80 px-1.5 py-0.5 text-2xs text-fg">
          {formatDuration(preview.duration_seconds)}
        </span>
      )}
    </div>
  );
}

function AudioPreview({ preview }: { preview: CanvasAssetPreview }) {
  const refresh = useRefreshAssetPreview();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  // 播放地址过期、正在换新地址：新地址到了自动接着播，不用再点一次
  const [resume, setResume] = useState(false);
  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    // 浏览器拒绝播放时 play() 返回被拒的 Promise；地址失效由 onError 处理
    if (element.paused) void Promise.resolve(element.play()).catch(() => undefined);
    else element.pause();
  };
  const name = preview.name ?? "音频";
  return (
    <div className="flex items-center gap-2 rounded-md bg-surface-2 px-2.5 py-2">
      <button
        type="button"
        aria-label={playing ? "暂停" : "播放"}
        disabled={!preview.media_url}
        onClick={toggle}
        className="nodrag nokey inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-spark-500/15 text-spark-text transition-colors duration-instant hover:bg-spark-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spark-500/40 disabled:opacity-50"
      >
        {playing ? (
          <Pause size={13} strokeWidth={2} aria-hidden />
        ) : (
          <Play size={13} strokeWidth={2} className="translate-x-px" aria-hidden />
        )}
      </button>
      <AudioLines size={14} strokeWidth={1.75} className="shrink-0 text-fg-subtle" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-xs text-fg-muted" title={name}>
        {name}
      </span>
      <span className="tabular shrink-0 text-2xs text-fg-muted">{formatDuration(preview.duration_seconds)}</span>
      {preview.media_url && (
        <audio
          key={preview.media_url}
          ref={audio}
          src={preview.media_url}
          preload="none"
          autoPlay={resume}
          onPlay={() => {
            setPlaying(true);
            setResume(false);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => {
            setPlaying(false);
            // 只有画布真去换新地址时才等着接着播；否则之后别的素材触发的重签换来新地址，会突然自己响起来
            if (refresh(preview.asset_id)) setResume(true);
          }}
        />
      )}
    </div>
  );
}

function TextPreview({ excerpt }: { excerpt: string | null | undefined }) {
  if (!excerpt) return <p className="text-xs text-fg-subtle">没有可预览的文字</p>;
  return <p className="line-clamp-6 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">{excerpt}</p>;
}

/** 限高后变窄的图 / 视频：垫一条整宽的 surface-2 底，居中放。 */
function Stage({ capped, children }: { capped: boolean; children: ReactNode }) {
  return capped ? <div className="rounded-md bg-surface-2">{children}</div> : <>{children}</>;
}

interface Props {
  preview: CanvasAssetPreview | undefined;
  /** 节点自己记的媒体类型：还没有预览时按它定占位的形状（音频一行、文本几行、图片 / 视频 16:9）。 */
  media?: Media | null;
  /** 画布卡片里传 true：缩得很小时换色块。浮层里不传。 */
  degradeAtLowZoom?: boolean;
  /** 浮层里传 true：图片、视频限高（留边完整显示）。 */
  capped?: boolean;
}

/** 素材预览：图片 / 视频 / 音频 / 文本作品；浏览器只走同源卡片图与代理播放地址。 */
export function MediaPreview({ preview, media, degradeAtLowZoom = false, capped = false }: Props) {
  const status = useAssetPreviewStatus();
  if (!preview) {
    const shape = placeholderShape(media);
    return status.state === "failed" ? <FetchFailedPlaceholder shape={shape} /> : <LoadingPlaceholder shape={shape} />;
  }
  if (!preview.available) return <Unavailable />;
  switch (preview.media) {
    case "image":
      // 换了素材或换来新的原图地址：从头按「卡片图 > 缩略图 > 原图」再试一遍
      return (
        <Stage capped={capped}>
          {preview.mime_type === "image/tiff" ? <TiffImagePreview preview={preview} degrade={degradeAtLowZoom} capped={capped} /> : <ImagePreview
            key={`${preview.asset_id}|${preview.media_url ?? ""}`}
            preview={preview}
            degrade={degradeAtLowZoom}
            capped={capped}
          />}
        </Stage>
      );
    case "video":
      return (
        <Stage capped={capped}>
          <VideoPreview key={preview.asset_id} preview={preview} degrade={degradeAtLowZoom} capped={capped} />
        </Stage>
      );
    case "audio":
      return <AudioPreview key={preview.asset_id} preview={preview} />;
    case "text":
      return <TextPreview excerpt={preview.text_excerpt} />;
    default:
      return <Unavailable />;
  }
}
