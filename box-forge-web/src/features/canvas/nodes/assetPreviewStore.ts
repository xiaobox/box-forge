import type { CanvasAssetPreview } from "../types";

export interface AssetPreviewStore {
  get(id: string): CanvasAssetPreview | undefined;
  all(): ReadonlyMap<string, CanvasAssetPreview>;
  /** id 为 null 订阅整张表（任何一件变了都通知）。 */
  subscribe(id: string | null, listener: () => void): () => void;
  /** 发布新表：只通知预览对象引用变了的 id（能沿用的条目对象不变，见 useAssetPreviews）。 */
  publish(next: ReadonlyMap<string, CanvasAssetPreview>): void;
}

/** 素材预览的外部仓库（C26 / 第 2 批终审 B-5）：按 id 订阅，一个结果到达只重渲染读它的卡片。 */
export function createAssetPreviewStore(
  initial: ReadonlyMap<string, CanvasAssetPreview> = new Map(),
): AssetPreviewStore {
  let current = initial;
  const byId = new Map<string, Set<() => void>>();
  const whole = new Set<() => void>();
  return {
    get: (id) => current.get(id),
    all: () => current,
    subscribe(id, listener) {
      const set = id === null ? whole : (byId.get(id) ?? byId.set(id, new Set()).get(id)!);
      set.add(listener);
      return () => {
        set.delete(listener);
        // 这件素材没人看了就不留空集合（卡片随视口频繁挂卸）；只删自己那一份，旧的退订函数不会删掉之后新建的
        if (id !== null && set.size === 0 && byId.get(id) === set) byId.delete(id);
      };
    },
    publish(next) {
      if (next === current) return;
      const changed: string[] = [];
      for (const [id, value] of next) if (current.get(id) !== value) changed.push(id);
      for (const id of current.keys()) if (!next.has(id)) changed.push(id);
      current = next;
      if (changed.length === 0) return;
      for (const id of changed) byId.get(id)?.forEach((listener) => listener());
      whole.forEach((listener) => listener());
    },
  };
}
