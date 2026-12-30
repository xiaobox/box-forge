/**
 * seconds → "m:ss"（音频/参考视频时长徽标共用；Library 音频卡 / 预览 modal /
 * 音频参考素材候选都要展示 mm:ss，抽这里避免多处各写一份格式化逻辑）。
 * 无效值（null/undefined/负数/NaN）落 "--:--" 占位，而非抛错或渲染 "0:00" 误导。
 */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.round(seconds);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${mm}:${String(ss).padStart(2, "0")}`;
}
