import { Music2, UserRound } from "lucide-react";
import { TextPreviewPane } from "../../features/library/components/TextPreviewPane";
import type { AssetTextSource } from "../../features/library/hooks/useAssetText";
import { formatDuration } from "../../lib/formatDuration";
import { AssetViewer, Tag } from "../components/forge";
import type { ActiveAsset } from "./useActiveAsset";

/** 语音卡声波 motif —— 与 Library `AssetCard` 音频分支同一范式,
 *  这里给弹层大预览区用更长的条数(区域比卡片宽得多)。 */
const MODAL_AUDIO_WAVEFORM_HEIGHTS = [
  28, 52, 38, 70, 45, 90, 60, 34, 78, 50, 65, 30, 85, 42, 58, 95, 40, 62, 32, 74, 48, 88, 36, 55,
];

export type AssetMediaKind = "image" | "video" | "audio" | "text";

interface Props {
  media: AssetMediaKind;
  /** 左上角类型标签（文本面板头部自带「文本」标签，不用它）。 */
  categoryLabel: string;
  /** 数字人作品：类型标签带人像图标、用 ember。 */
  digitalHuman?: boolean;
  /** 打开时看的那一件：文本全文按它取。 */
  entryAssetId: string;
  active: ActiveAsset;
  /** 只看：视频 / 音频播放器菜单不带下载，文本不给「复制全文」。 */
  viewOnly?: boolean;
  textExcerpt?: string | null;
  charCount?: number | null;
  /** 文本全文从哪读；不给时读作品全文接口。 */
  textSource?: AssetTextSource | null;
  /** 全屏开合：弹层据此让 Esc 先退出全屏。 */
  onFullscreenChange?: (fullscreen: boolean) => void;
}

/**
 * 作品详情左侧的媒体展示：图片大图（放大镜、全屏）、视频（有声、进度条、全屏）、音频播放器、文本全文，多张左右翻。
 * 「我的作品」详情与画布详情共用；信息栏与操作各自写。
 * 性能口径：视频不 autoPlay（避免点开即拉 10-50MB）；图片先用封面占位，原图到了再换。
 * 高度口径：min-h-[60vh] lg:min-h-[70vh] 给 PreviewMedia 一个稳定的父容器高度，避免 h-full 塌成 0。
 */
export function AssetMediaPane({
  media,
  categoryLabel,
  digitalHuman = false,
  entryAssetId,
  active,
  viewOnly = false,
  textExcerpt = null,
  charCount = null,
  textSource = null,
  onFullscreenChange,
}: Props) {
  const isText = media === "text";
  const isAudio = media === "audio";
  const isVideo = media === "video";
  return (
    <div
      className={
        isText
          ? "relative flex h-[60vh] flex-col overflow-hidden rounded-xl bg-bg lg:h-[70vh]"
          : "group relative flex min-h-[60vh] items-center justify-center overflow-hidden rounded-xl bg-bg lg:min-h-[70vh]"
      }
    >
      {isText ? (
        <TextPreviewPane
          assetId={entryAssetId}
          excerpt={textExcerpt}
          charCount={charCount}
          copyable={!viewOnly}
          textSource={textSource}
        />
      ) : isAudio ? (
        <div className="relative flex h-full w-full flex-col items-center justify-center gap-8 px-10 py-10">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-10 top-14 flex h-28 items-end justify-center gap-1 opacity-20"
          >
            {MODAL_AUDIO_WAVEFORM_HEIGHTS.map((h, i) => (
              <span
                key={i}
                className="w-1.5 flex-1 rounded-t-sm bg-spark-500"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-spark-500/15 text-spark-500">
            <Music2 size={28} strokeWidth={1.5} />
          </span>
          {active.isResolving ? (
            <p className="relative text-xs text-fg-subtle">加载音频中…</p>
          ) : active.urlError ? (
            <p className="relative text-sm text-error">{active.urlError}</p>
          ) : (
            <audio
              src={active.url}
              controls
              controlsList={viewOnly ? "nodownload" : undefined}
              preload="metadata"
              className="relative w-full max-w-md"
            />
          )}
          <span className="relative font-mono text-xs tabular-nums text-fg-subtle">
            {formatDuration(active.durationSeconds)}
          </span>
        </div>
      ) : (
        <AssetViewer
          activeAssetId={active.assetId}
          activeUrl={active.url}
          activeThumbnailUrl={active.thumbnailUrl}
          isVideo={isVideo}
          siblings={active.siblings}
          onActiveAssetIdChange={active.setAssetId}
          enableMagnifier={!isVideo}
          enableFullscreen
          onFullscreenChange={onFullscreenChange}
          noDownload={viewOnly}
        />
      )}

      {!isText && (
        <span className="pointer-events-none absolute left-3 top-3 z-10">
          <Tag variant={digitalHuman ? "forge" : isVideo || isAudio ? "spark" : "forge"}>
            {digitalHuman && <UserRound size={12} strokeWidth={2} className="mr-1" />}
            {categoryLabel}
          </Tag>
        </span>
      )}
    </div>
  );
}
