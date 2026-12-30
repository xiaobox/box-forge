import type { VideoSlot } from "../../lib/types";

export type VideoFrameRateConstraint = Pick<VideoSlot, "min_fps" | "max_fps">;
export const VIDEO_METADATA_CHECKING = "正在检查参考视频…";
export const VIDEO_FPS_UNREADABLE = "无法读取参考视频帧率，请重新检查或换一个 MP4 / MOV 文件";

export function requiresVideoFrameRateCheck(slot?: VideoFrameRateConstraint): boolean {
  return slot?.min_fps != null || slot?.max_fps != null;
}

export function referenceVideoFrameRateError(
  slot: VideoFrameRateConstraint | undefined,
  frameRate: number | null | undefined,
): string | null {
  if (!requiresVideoFrameRateCheck(slot)) return null;
  if (frameRate == null || !Number.isFinite(frameRate) || frameRate <= 0) return VIDEO_FPS_UNREADABLE;
  if ((slot?.min_fps != null && frameRate < slot.min_fps) ||
      (slot?.max_fps != null && frameRate > slot.max_fps)) {
    const range = slot?.min_fps != null && slot?.max_fps != null
      ? `${slot.min_fps}–${slot.max_fps}`
      : slot?.min_fps != null ? `≥ ${slot.min_fps}` : `≤ ${slot?.max_fps}`;
    return `参考视频帧率须为 ${range} fps（当前 ${Number(frameRate.toFixed(3))} fps），请换用符合要求的视频`;
  }
  return null;
}
