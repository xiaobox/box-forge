import { ImageOff, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ForgeShimmer } from "../../loading";

interface Props {
  /** 原图 / 原视频的预签名 URL。 */
  url: string;
  /** 缩略图 URL(可空);视频用作 poster;图片不再用作 crossfade(双层尺寸难对齐
   *  导致 reflow,改成 hover prefetch + cache miss 时 shimmer 占位)。 */
  thumbnailUrl: string | null;
  isVideo: boolean;
  /** 沿用宿主样式。 */
  className?: string;
  /** AssetViewer 全屏层调用时传 true:让媒体撑到 calc(100vh - 5rem)
   *  (留出 ThumbStrip + 边距空间),否则默认 70vh 限制让全屏跟 modal 一样大,反直觉。 */
  fullscreen?: boolean;
  /** 只看（画布只读查看）：视频播放器菜单里不给下载。默认不限制。 */
  noDownload?: boolean;
}

/**
 * Modal 中央区域的预览组件,供 AssetPreviewModal / DiscoverLightbox 共用。
 *
 * 设计口径:
 *
 * - **视频**: 不 autoPlay。有 thumbnail 时用作 `<video poster>` 立刻显示首帧,
 *   `preload="none"` 让浏览器在用户点 play 前完全不下 mp4。没 thumbnail 时
 *   不直接渲染纯黑 video(太丑),改渲染暖色 placeholder + 大播放按钮;用户
 *   点击才 mount video + autoPlay(用户手势满足浏览器 autoPlay 策略)。
 *
 * - **图片**: single img + max 约束 fit。原本试过 thumbnail-first crossfade,
 *   但 thumbnail (400px) 与原图 intrinsic 不同 → element box 大小不一致 →
 *   叠层或 swap 都会触发 reflow。改成依赖 AssetCard hover prefetch 让原图
 *   大概率在浏览器 cache 里(modal 打开秒开);cache miss 时 ForgeShimmer
 *   作 loading 占位,原图 onLoad 后 fade-in。
 *
 * - **尺寸约束**(图片 + 视频统一): maxWidth: 100% + maxHeight: 70vh,让
 *   浏览器按 intrinsic 比例 fit 这两个 cap。不能用 width/height: 100% (会
 *   反向用 intrinsic 撑爆父容器,实测竖屏 9:16 撑到 824x1478)。不能用 CSS
 *   aspect-ratio fallback (会 override intrinsic ratio 把竖屏压成 16:9)。
 */
export function PreviewMedia({
  url,
  thumbnailUrl,
  isVideo,
  className,
  fullscreen = false,
  noDownload = false,
}: Props) {
  const [fullImgLoaded, setFullImgLoaded] = useState(false);
  // 图片加载失败(预签名过期 / 对象已删)→ 渲染错误占位;没有它 fullImgLoaded
  // 永远 false,shimmer 永久转,用户以为还在加载。
  const [fullImgFailed, setFullImgFailed] = useState(false);
  const [userTriggeredVideoLoad, setUserTriggeredVideoLoad] = useState(false);

  // url 切换时(同一 modal 接力下一张 asset)重置 loaded / failed 状态,
  // 否则会用前一张的「已加载」状态导致 shimmer 不出现(或错误占位黏住新图)。
  useEffect(() => {
    setFullImgLoaded(false);
    setFullImgFailed(false);
  }, [url]);

  // modal:70vh 防撑爆 dialog;全屏:让到 calc(100vh - 5rem),给 ThumbStrip
  // (~72px) + 一点呼吸空间,真把"全屏"放大开。
  const mediaMaxHeight = fullscreen ? "calc(100vh - 5rem)" : "70vh";

  if (isVideo) {
    if (!thumbnailUrl && !userTriggeredVideoLoad) {
      return (
        <VideoPlaceholder
          className={className}
          fullscreen={fullscreen}
          onTrigger={() => setUserTriggeredVideoLoad(true)}
        />
      );
    }
    return (
      <video
        src={url}
        poster={thumbnailUrl ?? undefined}
        controls
        controlsList={noDownload ? "nodownload" : undefined}
        loop
        playsInline
        preload={userTriggeredVideoLoad ? "auto" : "none"}
        autoPlay={userTriggeredVideoLoad}
        style={{ maxWidth: "100%", maxHeight: mediaMaxHeight }}
        className={"block " + (className ?? "")}
      />
    );
  }

  // 图片:single img + maxWidth/maxHeight 自然 fit。cache miss 时 shimmer
  // 占位(撑出父容器尺寸),原图 onLoad 触发 fade-in;onError 落错误占位。
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      {!fullImgLoaded && !fullImgFailed && (
        <ForgeShimmer className="pointer-events-none absolute inset-2 rounded-lg" />
      )}
      {fullImgFailed ? (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-fg-subtle">
          <ImageOff size={22} strokeWidth={1.5} />
          <span className="text-xs">图片加载失败</span>
        </div>
      ) : (
        <img
          src={url}
          alt="generated asset"
          onLoad={() => setFullImgLoaded(true)}
          onError={() => setFullImgFailed(true)}
          style={{ maxWidth: "100%", maxHeight: mediaMaxHeight }}
          className={
            "block transition-opacity duration-300 ease-out " +
            (fullImgLoaded ? "opacity-100" : "opacity-0") +
            " " +
            (className ?? "")
          }
        />
      )}
    </div>
  );
}

interface VideoPlaceholderProps {
  className?: string;
  fullscreen?: boolean;
  onTrigger: () => void;
}

/** 视频没缩略图时的友好占位:暖色渐变 + 大 play 按钮 + 中文文案。
 *  点击触发 PreviewMedia 重渲染为真正的 <video autoPlay>。 */
function VideoPlaceholder({ className, fullscreen = false, onTrigger }: VideoPlaceholderProps) {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <button
      type="button"
      ref={containerRef}
      onClick={onTrigger}
      aria-label="点击播放视频"
      style={{ aspectRatio: "16 / 9", maxHeight: fullscreen ? "calc(100vh - 5rem)" : "70vh" }}
      className={
        "group relative flex w-full cursor-pointer items-center justify-center overflow-hidden rounded-[inherit] " +
        "bg-gradient-to-br from-ember-500/20 via-surface-2 to-spark-500/20 " +
        "transition-colors duration-instant hover:from-ember-500/30 hover:to-spark-500/30 " +
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50 " +
        (className ?? "")
      }
    >
      <span className="pointer-events-none flex flex-col items-center gap-3">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-ember-500 shadow-elev-2 transition-transform duration-medium ease-enter group-hover:scale-110">
          <Play
            size={28}
            strokeWidth={1.75}
            fill="currentColor"
            className="ml-0.5 text-fg-on-ember"
          />
        </span>
        <span className="text-sm font-medium text-fg-muted">点击播放视频</span>
        <span className="text-2xs text-fg-subtle">
          这条作品未生成预览图,首次播放需要等加载
        </span>
      </span>
    </button>
  );
}
