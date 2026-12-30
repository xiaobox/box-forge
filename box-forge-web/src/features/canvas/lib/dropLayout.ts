import type { UploadMedia } from "./upload";

/** 一次加入几个文件时的排布：按卡片宽度横排，一行四个，超出换行；不叠成一摞（画布坐标）。 */
export const DROP_COLUMNS = 4;
export const DROP_GAP = 32;
/** 上传卡片最高多高：图片 / 视频按 9:16 竖图算（头部 36 + 预览 224×16/9 + 底边 12，取整），音频一行。 */
const VISUAL_CARD_HEIGHT = 448;
const AUDIO_CARD_HEIGHT = 96;

export function dropLayout(
  medias: readonly UploadMedia[],
  at: { x: number; y: number },
  cardWidth: number,
): Array<{ x: number; y: number }> {
  const positions: Array<{ x: number; y: number }> = [];
  let rowTop = at.y;
  for (let start = 0; start < medias.length; start += DROP_COLUMNS) {
    const row = medias.slice(start, start + DROP_COLUMNS);
    row.forEach((_, column) => positions.push({ x: at.x + column * (cardWidth + DROP_GAP), y: rowTop }));
    const rowHeight = Math.max(...row.map((media) => (media === "audio" ? AUDIO_CARD_HEIGHT : VISUAL_CARD_HEIGHT)));
    rowTop += rowHeight + DROP_GAP;
  }
  return positions;
}
