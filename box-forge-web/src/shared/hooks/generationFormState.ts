import type { ModelInfo } from "../../lib/types";

/** useGenerationFormBase 的纯状态转移逻辑——从 hook 里抽出来，无 React、可单测。
 *  hook 只负责 React IO（useState/useEffect 编排），这些函数负责「算什么」。 */

export type ParamRecord = Record<string, string | number | boolean>;
export interface SlotRange {
  start: number;
  end: number;
}
type SlotLike = { max_count: number };

/** 每个 slot 占 max(1, max_count) 个扁平位置；总容量 = 各 slot 之和。 */
export function slotCapacity(slots: readonly SlotLike[]): number {
  return slots.reduce((sum, s) => sum + Math.max(1, s.max_count), 0);
}

/** 把 slots 映射成扁平 inputAssetIds 的连续区间 [{start,end}]（end 独占）。 */
export function computeSlotRanges(slots: readonly SlotLike[]): SlotRange[] {
  const ranges: SlotRange[] = [];
  let pos = 0;
  for (const s of slots) {
    const cap = Math.max(1, s.max_count);
    ranges.push({ start: pos, end: pos + cap });
    pos += cap;
  }
  return ranges;
}

/** 把 inputAssetIds pad/slice 到 capacity。长度恰好相等时返回原数组引用——
 *  让 setInputAssetIds(prev => reshapeToCapacity(prev, cap)) 在无变化时被 React 跳过重渲染。 */
export function reshapeToCapacity(
  ids: (string | null)[],
  capacity: number,
): (string | null)[] {
  if (ids.length === capacity) return ids;
  if (ids.length > capacity) return ids.slice(0, capacity);
  return [...ids, ...Array(capacity - ids.length).fill(null)];
}

/** 按 supported_params 算每个 chip 的初值：优先 default_params[k]（须命中 opts 之一，
 *  防御 entry 误写 default 不在 supported 范围内）；否则 opts[0]。空 opts 跳过。 */
export function deriveDefaultParams(model: ModelInfo): ParamRecord {
  const defaults = model.default_params ?? {};
  const init: ParamRecord = {};
  for (const [k, opts] of Object.entries(model.supported_params)) {
    if (opts.length === 0) continue;
    const explicit = defaults[k];
    if (explicit !== undefined && opts.some((o) => String(o) === String(explicit))) {
      init[k] = explicit as string | number | boolean;
    } else {
      init[k] = opts[0];
    }
  }
  return init;
}

/** 把 params.seed 抽成独立 seed 字符串（PromptForm 的 seed input 读它），返回剥离 seed 的
 *  params 副本。seed 非 number/string（如历史脏 boolean）时不剥离、seed 视为空。 */
export function splitSeedFromParams(params: ParamRecord): { seed: string; params: ParamRecord } {
  const rest = { ...params };
  const seedVal = rest.seed;
  if (typeof seedVal === "number" || typeof seedVal === "string") {
    delete rest.seed;
    return { seed: String(seedVal), params: rest };
  }
  return { seed: "", params: rest };
}
