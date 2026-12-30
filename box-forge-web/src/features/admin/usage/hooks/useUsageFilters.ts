import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { nextUsageSort, type UsageSort, type UsageSortKey } from "../sortUsageRows";
import type { UsageDimension, UsageMetric } from "../types";

/**
 * 使用统计页筛选 hook —— URL 是真源（?dim=&metric=&sort=&q=），mirror 发现页
 * useDiscoverFilters 范式。跳去用户作品页再返回时状态从 URL 恢复；默认值省略参数
 * 保持 URL 干净，非法值静默 fallback。页内筛选变化用 replace 写 URL，不堆 history。
 *
 * 搜索是文本输入：受控值走本地 state（中文 IME 组合输入不经 URL 往返），URL 只作为
 * 恢复源在 mount 时读一次。
 */

export function parseUsageDimension(raw: string | null): UsageDimension {
  if (raw === "team" || raw === "user") return raw;
  return "project";
}

export function parseUsageMetric(raw: string | null): UsageMetric {
  return raw === "task" ? "task" : "asset";
}

const SORT_KEYS: readonly UsageSortKey[] = ["day", "week", "month", "total"];

export function parseUsageSort(raw: string | null): UsageSort | null {
  if (!raw) return null;
  const [key, direction] = raw.split("_");
  if (!SORT_KEYS.includes(key as UsageSortKey)) return null;
  if (direction !== "desc" && direction !== "asc") return null;
  return { key: key as UsageSortKey, direction };
}

export function serializeUsageSort(sort: UsageSort): string {
  return `${sort.key}_${sort.direction}`;
}

export function useUsageFilters() {
  const [params, setParams] = useSearchParams();

  const dimension = parseUsageDimension(params.get("dim"));
  const metric = parseUsageMetric(params.get("metric"));
  const sort = parseUsageSort(params.get("sort"));
  const [search, setSearchState] = useState(() => params.get("q") ?? "");

  const updateParams = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setDimension = useCallback(
    (d: UsageDimension) => {
      setSearchState("");
      updateParams((next) => {
        if (d === "project") next.delete("dim");
        else next.set("dim", d);
        next.delete("q");
      });
    },
    [updateParams],
  );

  const setMetric = useCallback(
    (m: UsageMetric) => {
      updateParams((next) => {
        if (m === "asset") next.delete("metric");
        else next.set("metric", m);
      });
    },
    [updateParams],
  );

  const setSearch = useCallback(
    (q: string) => {
      setSearchState(q);
      updateParams((next) => {
        if (q.trim()) next.set("q", q);
        else next.delete("q");
      });
    },
    [updateParams],
  );

  const toggleSort = useCallback(
    (key: UsageSortKey) => {
      const next = nextUsageSort(parseUsageSort(params.get("sort")), key);
      updateParams((p) => {
        if (next) p.set("sort", serializeUsageSort(next));
        else p.delete("sort");
      });
    },
    [params, updateParams],
  );

  return { dimension, metric, search, sort, setDimension, setMetric, setSearch, toggleSort };
}
