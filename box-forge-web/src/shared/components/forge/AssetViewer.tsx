import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minus,
  Minimize2,
  Plus,
  Search,
  X,
  ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getAssetDownloadUrl } from "../../../features/text-to-image/api";
import type { AssetDownloadUrl } from "../../../lib/types";
import { PreviewMedia } from "./PreviewMedia";

/** 切兄弟图时预取的邻居窗口 (±2 = 共 4 张)。
 *  图片场景:prefetch 后再用 new Image() 触发浏览器后台下载,切过去 <img src> 走 HTTP cache 秒回。
 *  视频场景:只预取 download_url (省后端 RTT),不预下 mp4 本体 (10-50MB 浪费流量,用户手动点 play 才下)。 */
const NEIGHBOR_PREFETCH_OFFSETS = [-2, -1, 1, 2] as const;

/**
 * AssetViewer —— 共享的图/视频查看器组件,集成三个能力:
 *
 * 1. **兄弟图浏览**: siblings.length > 1 时显示底部 thumbnail 条 + 左右箭头 +
 *    键盘 ← →。siblings 列表的顺序 = generation.output_asset_ids 顺序。
 *
 * 2. **全屏**: toolbar `⊕` / 单击图 / `F` 键切换。全屏走 createPortal 到 body
 *    渲染独立 fixed inset-0 黑底层,modal 留在底下;Esc 退出全屏。
 *
 * 3. **放大镜** (image-only): toolbar `⊞` / `Z` 键 toggle。一个 180px 圆形 lens
 *    跟随 cursor,内部用 background-image 显示 zoom 后的原图 (2.5× 默认,滚轮 1.5x-5x)。
 *    rAF throttle 让移动丝滑,无 layout thrash。
 *
 * 调用方:AssetPreviewModal (Library / T2I / T2V) 和 DiscoverLightbox。
 * 父组件负责:activeAssetId state、activeUrl/activeThumbnailUrl 解析(TanStack Query
 * 拉 /api/v1/assets/{id}/download-url)、onActiveAssetIdChange 回调切兄弟。
 */

export interface AssetViewerSibling {
  asset_id: string;
  /** Thumbnail proxy URL (`/api/v1/assets/<id>/thumb`) 或 null。
   *  Discover 的兄弟可直接构造该 URL;有 thumbnail_storage_key 的资产代理返回缩略图,
   *  没有时 thumb 端点 404 → `<img onError>` 走 fallback placeholder。 */
  thumbnail_url: string | null;
}

interface Props {
  activeAssetId: string;
  /** 当前 active asset 的全分辨率 presigned URL (父组件 lazy 解析后传入)。
   *  兄弟切换时父组件重新解析 + 重传 → activeUrl 变化触发 PreviewMedia 重载。 */
  activeUrl: string;
  activeThumbnailUrl: string | null;
  isVideo: boolean;
  /** 同一 generation 的全部 output asset(包含 active 自己),长度 ≤1 时不渲染 thumb 条 / 箭头。 */
  siblings: AssetViewerSibling[];
  onActiveAssetIdChange: (assetId: string) => void;
  /** 视频禁用放大镜(loupe 不适合 video 帧)。default true for image。 */
  enableMagnifier?: boolean;
  enableFullscreen?: boolean;
  /** 父 modal 控制层用,fullscreen 切换时父侧可隐藏 aside 等。 */
  onFullscreenChange?: (isFullscreen: boolean) => void;
  /** 只看（画布只读查看）：视频播放器菜单里不给下载（弹层内与全屏层都是）。默认不限制。 */
  noDownload?: boolean;
}

const MAGNIFIER_SIZE = 180; // 圆形 lens 直径 (px)
const MAGNIFIER_MIN_ZOOM = 1.5;
const MAGNIFIER_MAX_ZOOM = 5;
const MAGNIFIER_DEFAULT_ZOOM = 2.5;
const MAGNIFIER_ZOOM_STEP = 0.25;

export function AssetViewer({
  activeAssetId,
  activeUrl,
  activeThumbnailUrl,
  isVideo,
  siblings,
  onActiveAssetIdChange,
  enableMagnifier = true,
  enableFullscreen = true,
  onFullscreenChange,
  noDownload = false,
}: Props) {
  const activeIndex = siblings.findIndex((s) => s.asset_id === activeAssetId);
  const hasSiblings = siblings.length > 1;
  const isImage = !isVideo;

  const [fullscreen, setFullscreen] = useState(false);
  const [magnifying, setMagnifying] = useState(false);
  const [zoom, setZoom] = useState(MAGNIFIER_DEFAULT_ZOOM);
  const didNotifyFullscreenRef = useRef(false);

  // 切到下一/上一兄弟。activeIndex < 0 (active 不在 siblings 列表) 时静默 no-op,
  // 避免老 generation 数据漂移导致 navigation 爆炸。
  const goPrev = useCallback(() => {
    if (!hasSiblings || activeIndex < 0) return;
    const prev = siblings[(activeIndex - 1 + siblings.length) % siblings.length];
    onActiveAssetIdChange(prev.asset_id);
  }, [hasSiblings, activeIndex, siblings, onActiveAssetIdChange]);

  const goNext = useCallback(() => {
    if (!hasSiblings || activeIndex < 0) return;
    const next = siblings[(activeIndex + 1) % siblings.length];
    onActiveAssetIdChange(next.asset_id);
  }, [hasSiblings, activeIndex, siblings, onActiveAssetIdChange]);

  // === 邻居 prefetch:active 变化时,提前拉 ±1/±2 兄弟的 presigned URL,
  //     图片场景再用 new Image() 触发浏览器后台下载 + decode,让切兄弟接近无感。
  //     - prefetchQuery 命中已有 cache 时是 no-op,反复触发安全
  //     - SiblingThumbButton / 父级 modal 的 useQuery 都用同一个 ["asset-url", id] key,
  //       prefetch 完成后他们一旦 enabled 即命中 cache,不发新请求
  //     - 视频仅预取 URL (省 1 个 RTT),不预下本体 (浪费流量 + 用户体感无差) ===
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!hasSiblings || activeIndex < 0) return;
    const total = siblings.length;
    for (const d of NEIGHBOR_PREFETCH_OFFSETS) {
      const idx = ((activeIndex + d) % total + total) % total;
      const neighbor = siblings[idx];
      if (!neighbor || neighbor.asset_id === activeAssetId) continue;
      const key = ["asset-url", neighbor.asset_id];
      queryClient
        .prefetchQuery({
          queryKey: key,
          queryFn: () => getAssetDownloadUrl(neighbor.asset_id),
          staleTime: 30 * 60 * 1000,
        })
        .then(() => {
          if (isVideo) return;
          const data = queryClient.getQueryData<AssetDownloadUrl>(key);
          const url = data?.download_url;
          if (!url) return;
          // 后台 fetch 图本体进 HTTP cache。decoding=async 让 decode 走 worker
          // 线程不阻塞主线程;成功失败都不需要 wire 到 React state。
          const img = new Image();
          img.decoding = "async";
          img.src = url;
        })
        .catch(() => {
          // prefetch 失败静默 —— 用户真正切过去时 useQuery 会重试并展示错误
        });
    }
  }, [activeAssetId, activeIndex, hasSiblings, siblings, isVideo, queryClient]);

  const toggleFullscreen = useCallback(() => {
    if (!enableFullscreen) return;
    setFullscreen((v) => !v);
  }, [enableFullscreen]);

  useLayoutEffect(() => {
    if (!didNotifyFullscreenRef.current) {
      didNotifyFullscreenRef.current = true;
      return;
    }
    onFullscreenChange?.(fullscreen);
  }, [fullscreen, onFullscreenChange]);

  const toggleMagnifier = useCallback(() => {
    if (!enableMagnifier || !isImage) return;
    setMagnifying((v) => !v);
  }, [enableMagnifier, isImage]);

  // 倍率调整 helper —— 给键盘 + / - / 工具条 ± 共用。clamp 到 [1.5, 5]。
  const adjustZoom = useCallback((delta: number) => {
    setZoom((z) => {
      const next = z + delta;
      if (next < MAGNIFIER_MIN_ZOOM) return MAGNIFIER_MIN_ZOOM;
      if (next > MAGNIFIER_MAX_ZOOM) return MAGNIFIER_MAX_ZOOM;
      return Math.round(next * 100) / 100; // 防浮点累积
    });
  }, []);

  // === 键盘 1:left/right/F/Z/+/-(全程监听,不挡其它 Esc 接收方) ===
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable)) {
        return;
      }
      if (e.key === "ArrowLeft" && hasSiblings) {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight" && hasSiblings) {
        e.preventDefault();
        goNext();
      } else if ((e.key === "f" || e.key === "F") && enableFullscreen) {
        e.preventDefault();
        toggleFullscreen();
      } else if ((e.key === "z" || e.key === "Z") && enableMagnifier && isImage) {
        e.preventDefault();
        toggleMagnifier();
      } else if (
        (e.key === "+" || e.key === "=") &&
        magnifying &&
        enableMagnifier &&
        isImage
      ) {
        // = 跟 + 同物理键 (Shift+= 才出 +);两个都接,Mac/Win 都顺手
        e.preventDefault();
        adjustZoom(MAGNIFIER_ZOOM_STEP);
      } else if (e.key === "-" && magnifying && enableMagnifier && isImage) {
        e.preventDefault();
        adjustZoom(-MAGNIFIER_ZOOM_STEP);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [
    hasSiblings,
    goPrev,
    goNext,
    enableFullscreen,
    enableMagnifier,
    isImage,
    magnifying,
    toggleFullscreen,
    toggleMagnifier,
    adjustZoom,
  ]);

  // === 键盘 2:Esc only in fullscreen,capture-phase + stopImmediatePropagation 抢在
  //     宿主 modal(Discover lightbox / Radix Dialog)的 Esc-关 modal 之前消费,
  //     避免一脚 Esc 同时退全屏 + 关 modal。fullscreen=false 时根本不注册,让宿主 Esc 正常用。 ===
  useEffect(() => {
    if (!fullscreen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleFullscreen();
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [fullscreen, toggleFullscreen]);

  // === 主渲染 (modal 内置容器 vs fullscreen 全屏层) ===
  const viewerCore = (
    <ViewerStage
      activeUrl={activeUrl}
      activeThumbnailUrl={activeThumbnailUrl}
      isVideo={isVideo}
      magnifying={magnifying && isImage}
      zoom={zoom}
      onAdjustZoom={adjustZoom}
      onImageClick={() => {
        if (enableFullscreen && !magnifying) toggleFullscreen();
      }}
      counterText={hasSiblings && activeIndex >= 0 ? `${activeIndex + 1} / ${siblings.length}` : null}
      onPrev={hasSiblings ? goPrev : null}
      onNext={hasSiblings ? goNext : null}
      onToggleFullscreen={enableFullscreen ? toggleFullscreen : null}
      onToggleMagnifier={enableMagnifier && isImage ? toggleMagnifier : null}
      fullscreen={fullscreen}
      noDownload={noDownload}
    />
  );

  return (
    <>
      <div className="relative flex h-full w-full flex-col">
        <div className="relative flex min-h-[60vh] flex-1 items-center justify-center overflow-hidden rounded-md bg-bg lg:min-h-[70vh]">
          {/* fullscreen 开时不渲染 inner —— 否则 modal 层的 <video> 仍挂在 DOM 里继续播,
              用户在 fullscreen 层再点一次 play 会变成同一段视频上下两层同时出声。
              退出 fullscreen 时 inner 重挂载:图片走 cache 秒回;视频 paused 需重新点 play。 */}
          {!fullscreen && viewerCore}
        </div>
        {hasSiblings && !fullscreen && (
          <ThumbStrip
            siblings={siblings}
            activeAssetId={activeAssetId}
            onSelect={onActiveAssetIdChange}
          />
        )}
      </div>
      {/* 全屏层 createPortal 到 document.body —— inline render 会被 Radix Dialog
          的 transform (`-translate-{x,y}-1/2` 居中) 困住:transform 让 Dialog.Content
          成为 fixed 的 containing block,inset-0 引用 Dialog box (max-h:90vh + max-w:1200)
          而非真 viewport,导致全屏只盖到 modal 范围 + 视频按 100vh 单位计算后撑爆容器
          被父级 overflow-hidden 切上下。Portal 到 body 摆脱 transform 祖先,inset-0 恢复
          viewport-relative。Radix `aria-hidden-siblings` 是 mount-time snapshot,只对
          Dialog open 那一刻已存在的 body 子节点设 inert,fullscreen 层之后才插入不会被
          影响 → 真鼠标 click 正常(老注释里说"被 inert 屏蔽"是历史版本/误判)。 */}
      {fullscreen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="pointer-events-auto fixed inset-0 z-[60] flex flex-col bg-black"
            role="dialog"
            aria-label="全屏查看"
          >
            <div className="relative flex flex-1 items-center justify-center overflow-hidden">
              <ViewerStage
                activeUrl={activeUrl}
                activeThumbnailUrl={activeThumbnailUrl}
                isVideo={isVideo}
                magnifying={magnifying && isImage}
                zoom={zoom}
                onAdjustZoom={adjustZoom}
                onImageClick={() => {
                  if (!magnifying) toggleFullscreen();
                }}
                counterText={
                  hasSiblings && activeIndex >= 0 ? `${activeIndex + 1} / ${siblings.length}` : null
                }
                onPrev={hasSiblings ? goPrev : null}
                onNext={hasSiblings ? goNext : null}
                onToggleFullscreen={toggleFullscreen}
                onToggleMagnifier={enableMagnifier && isImage ? toggleMagnifier : null}
                fullscreen={true}
                noDownload={noDownload}
              />
            </div>
            {hasSiblings && (
              <ThumbStrip
                siblings={siblings}
                activeAssetId={activeAssetId}
                onSelect={onActiveAssetIdChange}
                variant="fullscreen"
              />
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// =========================================================================
// ViewerStage —— 图/视频 + toolbar + 箭头 + magnifier 的渲染容器
// (modal 内嵌 + fullscreen 两处复用)
// =========================================================================

/**
 * Hint chip 自动消失时长。短一些不挡用户,但够长让人扫一眼读完一行字 (~25 字)。
 * 退出再进 magnifier 模式会重新 reset 计时 → 再次显示一遍。
 */
const MAGNIFIER_HINT_TTL_MS = 4000;

interface StageProps {
  activeUrl: string;
  activeThumbnailUrl: string | null;
  isVideo: boolean;
  magnifying: boolean;
  zoom: number;
  /** 用 delta 调倍率(必须 functional setState,否则 rapid click 多次都用 stale prop 只生效一次)。 */
  onAdjustZoom: (delta: number) => void;
  onImageClick: () => void;
  counterText: string | null;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onToggleFullscreen: (() => void) | null;
  onToggleMagnifier: (() => void) | null;
  fullscreen: boolean;
  noDownload: boolean;
}

function ViewerStage({
  activeUrl,
  activeThumbnailUrl,
  isVideo,
  magnifying,
  zoom,
  onAdjustZoom,
  onImageClick,
  counterText,
  onPrev,
  onNext,
  onToggleFullscreen,
  onToggleMagnifier,
  fullscreen,
  noDownload,
}: StageProps) {
  // 给 PreviewMedia 包一层 div + ref,用 div 的 bounding rect 算 magnifier 鼠标坐标。
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  // 鼠标坐标用 ref 而非 state:60fps 移动若走 setState 每帧 reconcile 太重。
  const lastEventRef = useRef<{ x: number; y: number } | null>(null);
  // 「最近一次落在图内的 cursor 坐标」单独保存:zoom 通过 toolbar / 键盘改变时,
  // 用这个位置重渲染 lens(即便此刻 cursor 已经移到 toolbar 外侧 / 图外侧),
  // 让用户立即看到倍率变化反馈;否则要先动鼠标一下才看到效果,反馈断裂。
  const lastInsideImageRef = useRef<{ x: number; y: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Hint chip visibility:进 magnifier 模式 ~4s 后自动 fade,避免长期遮挡。
  // 退出 magnifier + 再进入,重新显示一遍。每个 ViewerStage 实例独立计时。
  const [hintVisible, setHintVisible] = useState(false);
  useEffect(() => {
    if (!magnifying) {
      setHintVisible(false);
      return;
    }
    setHintVisible(true);
    const t = window.setTimeout(() => setHintVisible(false), MAGNIFIER_HINT_TTL_MS);
    return () => window.clearTimeout(t);
  }, [magnifying]);

  const applyMagnifierFrame = useCallback(() => {
    rafIdRef.current = null;
    const ev = lastEventRef.current;
    const lens = lensRef.current;
    const stage = stageRef.current;
    if (!ev || !lens || !stage) return;
    const rect = stage.getBoundingClientRect();
    // 找到实际显示的 <img>(PreviewMedia 把图垂直水平居中,maxWidth/maxHeight fit
    // 所以 img 实际 box 比 stage 小)。用 img 的 rect 算才准。
    const imgEl = stage.querySelector("img");
    const imgRect = imgEl ? imgEl.getBoundingClientRect() : rect;
    const x = ev.x - imgRect.left;
    const y = ev.y - imgRect.top;
    // 鼠标不在图本体上时藏 lens
    if (x < 0 || y < 0 || x > imgRect.width || y > imgRect.height) {
      lens.style.opacity = "0";
      return;
    }
    // 记下「这次确实在图里」的 cursor 位置 —— zoom 改变时用这个位置 reapply
    lastInsideImageRef.current = { x: ev.x, y: ev.y };
    lens.style.opacity = "1";
    // lens 位置: cursor 中心
    const lensX = ev.x - rect.left - MAGNIFIER_SIZE / 2;
    const lensY = ev.y - rect.top - MAGNIFIER_SIZE / 2;
    lens.style.transform = `translate3d(${lensX}px, ${lensY}px, 0)`;
    // background-image 用原图,size 放大到 (img.displayWidth * zoom, img.displayHeight * zoom);
    // position 偏移让 cursor 对应像素出现在 lens 中心。
    const bgW = imgRect.width * zoom;
    const bgH = imgRect.height * zoom;
    const offsetX = x * zoom - MAGNIFIER_SIZE / 2;
    const offsetY = y * zoom - MAGNIFIER_SIZE / 2;
    lens.style.backgroundSize = `${bgW}px ${bgH}px`;
    lens.style.backgroundPosition = `-${offsetX}px -${offsetY}px`;
  }, [zoom]);

  // Zoom 变化时立即 reapply 一次 ——
  //   - 键盘 + / -:cursor 仍在图上,直接刷新 lens 倍率(不需要"动鼠标")
  //   - toolbar ± 点击:cursor 已经飞到 toolbar 上(图外),用 lastInsideImage
  //     位置渲染让 lens snap 回最近的图内位置 + 新倍率,反馈立即可见
  // magnifying off 时不跑(避免 lens 没渲染时 lensRef null 报错)。
  useEffect(() => {
    if (!magnifying) return;
    const cursorInsideImage = lastEventRef.current;
    if (cursorInsideImage) {
      // cursor 还在 stage 里(可能在图内、可能在 toolbar 上):一次 frame 让
      // applyMagnifierFrame 自己判图内/图外,图内就刷新,图外就藏。
      if (rafIdRef.current == null) {
        rafIdRef.current = window.requestAnimationFrame(applyMagnifierFrame);
      }
    } else if (lastInsideImageRef.current) {
      // cursor 已经移出 stage(例如点 toolbar 后又移开)——
      // 临时把 lastEventRef 设回最近图内位置走一次 frame 让 lens 重显
      lastEventRef.current = lastInsideImageRef.current;
      if (rafIdRef.current == null) {
        rafIdRef.current = window.requestAnimationFrame(applyMagnifierFrame);
      }
    }
  }, [zoom, magnifying, applyMagnifierFrame]);

  // 鼠标移动 → rAF schedule(60fps cap),不直接每帧 reconcile React。
  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!magnifying) return;
      lastEventRef.current = { x: e.clientX, y: e.clientY };
      if (rafIdRef.current == null) {
        rafIdRef.current = window.requestAnimationFrame(applyMagnifierFrame);
      }
    },
    [magnifying, applyMagnifierFrame],
  );

  const handleMouseLeave = useCallback(() => {
    if (lensRef.current) lensRef.current.style.opacity = "0";
    lastEventRef.current = null;
    // 注意 lastInsideImageRef 不清,留着给 zoom 变化时的 reapply 用(用户期望
    // 即使鼠标已经移开,点 toolbar 调整后 lens 仍能在原位置呈现新倍率)。
  }, []);

  // 放大镜滚轮调倍率必须吃掉滚动 —— React 把 wheel 以 passive 注册在 root,
  // 合成事件里 preventDefault 无效(console warning + 整个 modal 跟着滚),
  // 所以走原生 addEventListener({ passive: false }),仅 magnifier 激活时绑定。
  useEffect(() => {
    if (!magnifying) return;
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dir = e.deltaY > 0 ? -1 : 1;
      onAdjustZoom(dir * MAGNIFIER_ZOOM_STEP);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [magnifying, onAdjustZoom]);

  useEffect(() => {
    // magnifying 关闭时清掉 lens 状态 + 最近图内位置 cache(下次再开重新积累)
    if (!magnifying) {
      if (lensRef.current) lensRef.current.style.opacity = "0";
      lastInsideImageRef.current = null;
    }
    return () => {
      if (rafIdRef.current != null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [magnifying]);

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={
        "relative flex h-full w-full items-center justify-center" +
        (magnifying ? " cursor-crosshair" : "")
      }
    >
      {/* 中心媒体包装。两种形态:
          - 图片:外 <button> 点击切 fullscreen (cursor-zoom-in/-out 给暗示)
          - 视频:外 <div>,不接 click — 因为 PreviewMedia 内 VideoPlaceholder 也是
                  <button>,button 嵌套 button HTML 非法,浏览器 parse 时自动闭合外层,
                  DOM 错乱 → click 行为不可预期。视频的 play / pause 由 <video controls>
                  自带,全屏切换由 toolbar ⊕ 或 F 键触发,不需要"点视频切全屏"这层入口。
          cursor 语义:
            - magnifying: cursor-crosshair (放大镜模式)
            - 视频: cursor-default (video controls 自管)
            - 全屏态图片: cursor-zoom-out (镜中-,点击退出全屏)
            - 非全屏图片: cursor-zoom-in (镜中+,点击进入全屏) */}
      {isVideo ? (
        <div className="block max-h-full max-w-full">
          <PreviewMedia
            url={activeUrl}
            thumbnailUrl={activeThumbnailUrl}
            isVideo={isVideo}
            fullscreen={fullscreen}
            noDownload={noDownload}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={onImageClick}
          className={
            "block max-h-full max-w-full focus:outline-none " +
            (magnifying
              ? "cursor-crosshair"
              : fullscreen
                ? "cursor-zoom-out"
                : "cursor-zoom-in")
          }
          aria-label={fullscreen ? "点击退出全屏" : "点击切换全屏"}
          tabIndex={-1}
        >
          <PreviewMedia
            url={activeUrl}
            thumbnailUrl={activeThumbnailUrl}
            isVideo={isVideo}
            fullscreen={fullscreen}
          />
        </button>
      )}

      {/* Magnifier 提示条:进 magnifier 模式 ~4s 自动 fade,避免长期挡图。
          颜色选择口径:此 UI 一律漂浮在图上,所以用「固定深色 + 白字」(Apple Photos /
          Google Photos 都这套),不跟随主题。bg-bg/N 的 /N 在本项目编译失败(--bg 是
          var 而不是 channel split,Tailwind 3 silent drop opacity 修饰符),所以
          用 built-in `bg-black/N` 才能真出半透明。 */}
      {magnifying && (
        <div
          aria-live="polite"
          className={
            "pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-md bg-black/85 px-3 py-1.5 text-2xs font-medium text-white shadow-elev-3 ring-1 ring-white/20 backdrop-blur-md transition-opacity duration-500 " +
            (hintVisible ? "opacity-100" : "opacity-0")
          }
        >
          鼠标移到图上看局部 · 工具条 ± 或键盘 +/- 调倍率 · 按 Z 退出
        </div>
      )}

      {/* 放大镜 lens:absolute + transform translate,初始 opacity:0,鼠标进图才显示。
          pointerEvents none 让 wheel / move 落回 stage 容器统一处理。 */}
      {magnifying && (
        <div
          ref={lensRef}
          aria-hidden
          style={{
            width: MAGNIFIER_SIZE,
            height: MAGNIFIER_SIZE,
            backgroundImage: `url("${activeUrl}")`,
            backgroundRepeat: "no-repeat",
            transform: "translate3d(-9999px, -9999px, 0)",
          }}
          className="pointer-events-none absolute left-0 top-0 rounded-full opacity-0 ring-2 ring-ember-500/80 shadow-elev-3 transition-opacity duration-instant"
        />
      )}

      {/* Toolbar:counter + magnifier toggle + inline zoom 控件 (magnifying 时显示) + fullscreen。
          所有 chip / 按钮一律 bg-black/N + text-white(浮在图上需要固定高对比,不跟主题切;
          原 bg-bg/N 因 --bg 是 var-non-channel,Tailwind 3 silent drop /N,实测纯透明)。 */}
      <div className="pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-1.5">
        {counterText && (
          <span className="pointer-events-auto rounded-md bg-black/65 px-2 py-1 text-2xs font-medium text-white backdrop-blur-sm ring-1 ring-white/15">
            {counterText}
          </span>
        )}
        {/* magnifier 开启时显示 inline 缩放控件 — Mac 触摸板用户也能调倍率,
            不依赖鼠标滚轮 (deltaY=0 的精确 trackpad 不一定触发 onWheel)。 */}
        {magnifying && (
          <ZoomController
            zoom={zoom}
            onAdjustZoom={onAdjustZoom}
            min={MAGNIFIER_MIN_ZOOM}
            max={MAGNIFIER_MAX_ZOOM}
            step={MAGNIFIER_ZOOM_STEP}
          />
        )}
        {onToggleMagnifier && (
          <ToolbarButton
            onClick={onToggleMagnifier}
            active={magnifying}
            label={magnifying ? "退出放大镜 (Z)" : "放大镜 (Z)"}
            icon={magnifying ? <ZoomIn size={14} strokeWidth={1.75} /> : <Search size={14} strokeWidth={1.75} />}
          />
        )}
        {onToggleFullscreen && (
          <ToolbarButton
            onClick={onToggleFullscreen}
            active={false}
            label={fullscreen ? "退出全屏 (F / Esc)" : "全屏 (F)"}
            icon={
              fullscreen ? <Minimize2 size={14} strokeWidth={1.75} /> : <Maximize2 size={14} strokeWidth={1.75} />
            }
          />
        )}
        {fullscreen && onToggleFullscreen && (
          <ToolbarButton
            onClick={onToggleFullscreen}
            active={false}
            label="关闭全屏"
            icon={<X size={14} strokeWidth={1.75} />}
          />
        )}
      </div>

      {/* 左右兄弟箭头(siblings>1 才渲染)。常驻显示 + 默认半透明 + hover 加深;
          magnifier 模式也保留(用户经常想"放大看看下一张"),但 lens 覆盖图中央
          时不会跟箭头打架(箭头贴左右边缘 + 体积小)。Apple Photos / Google
          Photos 同款行为 —— 多图浏览的箭头要可见,不藏到 hover 才出。 */}
      {onPrev && (
        <button
          type="button"
          onClick={onPrev}
          aria-label="上一张"
          className="absolute left-3 top-1/2 z-10 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm ring-1 ring-white/15 opacity-70 transition-[opacity,background-color] duration-instant hover:bg-black/85 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <ChevronLeft size={18} strokeWidth={2} />
        </button>
      )}
      {onNext && (
        <button
          type="button"
          onClick={onNext}
          aria-label="下一张"
          className="absolute right-3 top-1/2 z-10 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm ring-1 ring-white/15 opacity-70 transition-[opacity,background-color] duration-instant hover:bg-black/85 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <ChevronRight size={18} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

/**
 * Inline 缩放控件:− [2.5×] +。magnifier ON 时显示在 toolbar。
 * 给触摸板用户(没鼠标滚轮)和习惯用按钮的人;键盘 +/- 也走同一 onZoomChange。
 * 设计点:中间数字 tabular-nums 防跳动;clamp 到 min 后 − 灰禁,clamp 到 max 后 + 灰禁。
 */
function ZoomController({
  zoom,
  onAdjustZoom,
  min,
  max,
  step,
}: {
  zoom: number;
  onAdjustZoom: (delta: number) => void;
  min: number;
  max: number;
  step: number;
}) {
  const atMin = zoom <= min + 1e-6;
  const atMax = zoom >= max - 1e-6;
  // adjustZoom 已 round 到 2 位小数,这里直接用 toString;整数省"."(3 而非 3.0)。
  const fmt = `${zoom}×`;
  return (
    <div className="pointer-events-auto flex items-center gap-0.5 rounded-md bg-black/65 px-1 py-1 ring-1 ring-white/15 backdrop-blur-sm">
      <button
        type="button"
        aria-label="减小放大倍率 (-)"
        title="减小放大倍率 (-)"
        onClick={() => onAdjustZoom(-step)}
        disabled={atMin}
        className="inline-flex h-6 w-6 items-center justify-center rounded text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Minus size={12} strokeWidth={2.25} />
      </button>
      <span className="min-w-[2.2rem] text-center text-2xs font-semibold tabular-nums text-white">
        {fmt}
      </span>
      <button
        type="button"
        aria-label="增大放大倍率 (+)"
        title="增大放大倍率 (+)"
        onClick={() => onAdjustZoom(step)}
        disabled={atMax}
        className="inline-flex h-6 w-6 items-center justify-center rounded text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus size={12} strokeWidth={2.25} />
      </button>
    </div>
  );
}

function ToolbarButton({
  onClick,
  active,
  label,
  icon,
}: {
  onClick: () => void;
  active: boolean;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={
        "pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-md backdrop-blur-sm ring-1 transition-colors duration-instant " +
        (active
          ? "bg-ember-500 text-fg-on-ember ring-ember-300 hover:bg-ember-600"
          : "bg-black/65 text-white ring-white/15 hover:bg-black/80")
      }
    >
      {icon}
    </button>
  );
}

// =========================================================================
// ThumbStrip —— 底部 thumbnail 横条 (siblings > 1 才渲染)
// =========================================================================

function ThumbStrip({
  siblings,
  activeAssetId,
  onSelect,
  variant = "modal",
}: {
  siblings: AssetViewerSibling[];
  activeAssetId: string;
  onSelect: (assetId: string) => void;
  variant?: "modal" | "fullscreen";
}) {
  // 让 active 缩略图始终可见:scrollIntoView center
  const containerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = containerRef.current?.querySelector(`[data-asset-id="${activeAssetId}"]`);
    if (el && "scrollIntoView" in el) {
      (el as HTMLElement).scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }
  }, [activeAssetId]);

  return (
    <div
      ref={containerRef}
      className={
        "no-scrollbar flex shrink-0 items-center justify-center gap-2 overflow-x-auto px-3 py-2 " +
        (variant === "fullscreen" ? "bg-black/40" : "border-t border-border/30 mt-2")
      }
      role="tablist"
      aria-label="同一组的其它作品"
    >
      {siblings.map((s) => (
        <SiblingThumbButton
          key={s.asset_id}
          sibling={s}
          isActive={s.asset_id === activeAssetId}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

/**
 * 单张 thumb 按钮 —— 抽出来才能各自维护 fallback state。
 *
 * 加载策略:
 * 1. 先用 thumbnail_url (`/api/v1/assets/<id>/thumb` proxy,带 1y immutable cache);
 * 2. proxy 404 (老 asset 无 thumbnail_storage_key) → lazy useQuery 拉 download_url
 *    (与外层切兄弟用同一个 ["asset-url", id] key,缓存共享,只 RTT 一次);
 * 3. 全失败 → 「?」placeholder。
 *
 * 这样存量(无 thumb_storage_key)和增量(有)资产都能正确显示;
 * 增量是常态路径(零额外 RTT),存量是 2026-05-18 之前 backfill 不全的老作品 fallback。
 */
function SiblingThumbButton({
  sibling,
  isActive,
  onSelect,
}: {
  sibling: AssetViewerSibling;
  isActive: boolean;
  onSelect: (assetId: string) => void;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  // 只有 thumb proxy 失败后才走 fallback fetch;成功路径 0 额外请求。
  const fallbackQuery = useQuery({
    queryKey: ["asset-url", sibling.asset_id],
    queryFn: () => getAssetDownloadUrl(sibling.asset_id),
    enabled: thumbFailed,
    staleTime: 30 * 60 * 1000,
  });
  const fallbackSrc = fallbackQuery.data?.download_url ?? null;
  const showThumbImg = !thumbFailed && sibling.thumbnail_url;
  const showFallbackImg = thumbFailed && fallbackSrc;
  const showPlaceholder = (!showThumbImg && !showFallbackImg) || fallbackQuery.isError;

  return (
    <button
      type="button"
      data-asset-id={sibling.asset_id}
      role="tab"
      aria-selected={isActive}
      onClick={() => onSelect(sibling.asset_id)}
      className={
        "relative h-14 w-14 shrink-0 overflow-hidden rounded-md transition-all duration-instant " +
        (isActive
          ? "ring-2 ring-ember-500 ring-offset-2 ring-offset-bg"
          : "opacity-70 ring-1 ring-fg/10 hover:opacity-100")
      }
    >
      {showThumbImg && (
        <img
          src={sibling.thumbnail_url!}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setThumbFailed(true)}
        />
      )}
      {showFallbackImg && (
        <img src={fallbackSrc} alt="" loading="lazy" className="h-full w-full object-cover" />
      )}
      {showPlaceholder && (
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface-2 text-[10px] text-fg-subtle"
          aria-hidden
        >
          ?
        </span>
      )}
    </button>
  );
}
