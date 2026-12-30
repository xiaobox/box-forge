export interface SlotAssignment {
  slots: (string | null)[];
  overflow: string[];
}

/**
 * 炉位分配（spec 2026-08-27-hearth-and-history §4）：
 * 1. 在位者若仍在途或在 hold 中 → 保住位置；否则释放。
 * 2. 未入位的 id 依次填第一个空位——hold 中的优先（正在收环的任务不能被挤掉）。
 * 3. 填不下的进 overflow（软上限竞态偶发 >3 个在途）。
 */
export function assignSlots(
  prev: readonly (string | null)[],
  inFlightIds: readonly string[],
  holdingIds: ReadonlySet<string>,
  size: number,
): SlotAssignment {
  const keep = new Set<string>([...inFlightIds, ...holdingIds]);
  const slots: (string | null)[] = Array.from({ length: size }, (_, i) => {
    const id = prev[i] ?? null;
    return id !== null && keep.has(id) ? id : null;
  });
  const placed = new Set(slots.filter((s): s is string => s !== null));
  // holdingIds 与 inFlightIds 可能有重叠（调用方通常已互斥过滤，但这里不依赖那份保证）——
  // 同一个 id 两次都填不下时只应该进 overflow 一次，否则炉台的「在途 N」会虚高。
  const overflowed = new Set<string>();
  const overflow: string[] = [];
  for (const id of [...holdingIds, ...inFlightIds]) {
    if (placed.has(id) || overflowed.has(id)) continue;
    const empty = slots.indexOf(null);
    if (empty === -1) {
      overflow.push(id);
      overflowed.add(id);
      continue;
    }
    slots[empty] = id;
    placed.add(id);
  }
  return { slots, overflow };
}

export function slotsEqual(a: readonly (string | null)[], b: readonly (string | null)[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
