import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDuration } from "../../../lib/formatDuration";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { FlowThumbnail } from "../home/FlowThumbnail";
import { VIDEO_HOVER_MS } from "../nodes/MediaPreview";
import type { CanvasTemplateListItem } from "../types";

const NO_COVER_FRAME = "border-b border-border bg-surface-2/60";

interface Props {
  item: Pick<CanvasTemplateListItem, "cover" | "thumbnail">;
  /**
   * 卡片被悬停或键盘聚焦的这一次（每次开始一个新号，离开为 null）：同一次持续 600ms 才挂播放器，离开立即卸下
   * （spec §8.1，与画布节点卡片的视频同一规则）。
   */
  playSession: number | null;
}

/**
 * 模版卡片的 16:10 封面框（与「最近画布」卡片同一个框）：视频显示封面 + 时长，悬停 / 聚焦 600ms 再静音循环播放；
 * 图片按卡片图完整显示；没有封面画流程缩略图，不伪造产出（spec §5.5）。
 * 封面地址读不出（签名过期、文件已不在）：不留破图标——封面图坏了换视频首帧，播放坏了退回封面图，都没有就退到无封面的框。
 */
export function TemplateCover({ item, playSession }: Props) {
  const cover = item.cover;
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const markFailed = (url: string) => setFailed((prev) => new Set(prev).add(url));
  const usable = (url: string | null | undefined): url is string => !!url && !failed.has(url);
  const videoUrl = cover?.media === "video" && usable(cover.video_url) ? cover.video_url : null;
  const posterUrl = usable(cover?.poster_url) ? cover.poster_url : null;
  const [readySession, setReadySession] = useState<number | null>(null);
  useEffect(() => {
    if (playSession === null || !videoUrl) return;
    const timer = window.setTimeout(() => setReadySession(playSession), VIDEO_HOVER_MS);
    return () => window.clearTimeout(timer);
  }, [playSession, videoUrl]);
  if (!cover) return <FlowThumbnail thumbnail={item.thumbnail} decorative className={NO_COVER_FRAME} />;
  if (!videoUrl && !posterUrl) {
    return item.thumbnail ? (
      <FlowThumbnail thumbnail={item.thumbnail} decorative className={NO_COVER_FRAME} />
    ) : (
      <div data-template-cover-fallback aria-hidden className={`aspect-[16/10] ${NO_COVER_FRAME}`} />
    );
  }
  const playing = videoUrl !== null && playSession !== null && readySession === playSession;
  return (
    <div className="relative aspect-[16/10] overflow-hidden border-b border-border bg-surface-2">
      {playing ? (
        <video
          data-template-cover-video
          src={videoUrl}
          poster={posterUrl ?? undefined}
          muted
          autoPlay
          loop
          playsInline
          aria-hidden
          onError={() => markFailed(videoUrl)}
          className="h-full w-full object-contain"
        />
      ) : posterUrl ? (
        <img
          src={posterUrl}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => markFailed(posterUrl)}
          className="h-full w-full object-contain"
        />
      ) : videoUrl ? (
        <FirstFrameStill videoUrl={videoUrl} onError={() => markFailed(videoUrl)} />
      ) : null}
      {videoUrl && !playing && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-bg/80 text-fg shadow-elev-1">
            <Play size={14} strokeWidth={2} className="translate-x-px" />
          </span>
        </span>
      )}
      {cover.media === "video" && cover.duration_seconds != null && (
        <span className="tabular absolute bottom-1.5 right-1.5 rounded-sm bg-bg/80 px-1.5 py-0.5 text-2xs text-fg">
          {formatDuration(cover.duration_seconds)}
        </span>
      )}
    </div>
  );
}

/**
 * 上传的视频没有派生图：挂一个只读元数据的静音视频，定在 0.1 秒当静态封面。一页 24 张卡，只给滚到视口附近的挂
 * （进入一次就留着），不在页面一打开就发出整页的元数据请求。
 */
function FirstFrameStill({ videoUrl, onError }: { videoUrl: string; onError: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  // 通用的「进入视口」哨兵：以浏览器视口为准，会按滚动祖先裁剪，首页内层滚动也认
  useInfiniteScroll(frame, () => setNear(true), !near);
  return (
    <div ref={frame} className="h-full w-full">
      {near && (
        <video
          src={`${videoUrl}#t=0.1`}
          preload="metadata"
          muted
          playsInline
          aria-hidden
          tabIndex={-1}
          onError={onError}
          className="pointer-events-none h-full w-full object-contain"
        />
      )}
    </div>
  );
}
