export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

const key = (canvasId: string) => `box-forge-canvas-viewport:${canvasId}`;

/** 视角按画布存在浏览器本地（spec K-9）；读不到或坏数据当没有。 */
export function readViewport(canvasId: string): Viewport | null {
  try {
    const raw = window.localStorage.getItem(key(canvasId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Viewport>;
    const ok = [value.x, value.y, value.zoom].every((n) => typeof n === "number" && Number.isFinite(n));
    return ok && (value.zoom as number) > 0 ? { x: value.x as number, y: value.y as number, zoom: value.zoom as number } : null;
  } catch {
    return null;
  }
}

export function writeViewport(canvasId: string, viewport: Viewport): void {
  try {
    window.localStorage.setItem(key(canvasId), JSON.stringify(viewport));
  } catch {
    // 隐私模式 / 配额满：视角只是方便，写不进就算了
  }
}
