export interface DayGroup<T> {
  /** 本地日期 YYYY-MM-DD。 */
  key: string;
  label: string;
  /** 今天或昨天——时间轨节点 ember 色。 */
  isRecent: boolean;
  rows: T[];
  failedCount: number;
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function keyOfDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** created_at（ISO）→ 浏览器本地日期 key。 */
export function dayKeyOf(iso: string): string {
  return keyOfDate(new Date(iso));
}

function shiftDays(now: Date, delta: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
}

/** 天标签：今天 / 昨天 / `M 月 D 日 · 周X`（跨年前缀年份）。 */
export function dayLabel(key: string, now: Date): string {
  if (key === keyOfDate(now)) return "今天";
  if (key === keyOfDate(shiftDays(now, -1))) return "昨天";
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  const core = `${m} 月 ${d} 日 · ${WEEKDAYS[date.getDay()]}`;
  return y === now.getFullYear() ? core : `${y} 年 ${core}`;
}

/** 按本地日期分组：天降序、天内 created_at 降序；isRecent = 今天 / 昨天。 */
export function groupByDay<T extends { created_at: string; status: string }>(
  rows: readonly T[],
  now: Date,
): DayGroup<T>[] {
  const sorted = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const recent = new Set([keyOfDate(now), keyOfDate(shiftDays(now, -1))]);
  const groups: DayGroup<T>[] = [];
  const byKey = new Map<string, DayGroup<T>>();
  for (const row of sorted) {
    const key = dayKeyOf(row.created_at);
    let g = byKey.get(key);
    if (!g) {
      g = { key, label: dayLabel(key, now), isRecent: recent.has(key), rows: [], failedCount: 0 };
      byKey.set(key, g);
      groups.push(g);
    }
    g.rows.push(row);
    if (row.status === "failed") g.failedCount += 1;
  }
  return groups;
}
