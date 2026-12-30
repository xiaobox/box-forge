import { useCallback, useEffect, useState } from "react";

/** 视频生成页的折叠记忆。每个生成页一把钥匙，互不覆盖。 */
export const T2V_HISTORY_COLLAPSED_STORAGE_KEY = "box-forge-t2v-history-collapsed";
/** 默认展开最近几个有作品的天组。 */
export const DEFAULT_EXPANDED_DAYS = 2;

type Overrides = Record<string, boolean>; // true = 折叠

function read(storageKey: string): Overrides {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Overrides) : {};
  } catch {
    return {};
  }
}

function write(storageKey: string, next: Overrides): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // 隐私模式等：只在内存里记
  }
}

/**
 * 出炉记录按天折叠的记忆（spec 2026-08-27-hearth-and-history §2「折叠」）：
 * 用户显式切换过的天按记忆；没切换过的按「最近两个天组展开、其余折叠」。
 * `?g=` 定位带来的展开只在本次会话（forcedOpen，不持久化）——自己每次提交都会写 ?g=，
 * 落地展开若写进记忆，几周后每个生成过的日期都带显式 false，默认折叠规则永远不再生效。
 * `storageKey` 由调用页传入：四个生成页各记各的，一页折叠不影响另一页。
 * `storageKey` 是挂载期常量——初始 state 只在 mount 时读一次；换页即换组件实例（新挂载），
 * 同一实例运行时切键不会重读新键的记忆（write effect 会把旧读到的 overrides 写去新键）。
 */
export function useCollapsedDays(storageKey: string) {
  const [overrides, setOverrides] = useState<Overrides>(() => read(storageKey));
  const [forcedOpen, setForcedOpen] = useState<ReadonlySet<string>>(() => new Set<string>());

  // 只有用户显式切换写进 overrides，持久化落到这个只读 state 的 effect 里，与 setState 分离。
  useEffect(() => {
    write(storageKey, overrides);
  }, [storageKey, overrides]);

  const isExpanded = useCallback(
    (key: string, index: number): boolean =>
      forcedOpen.has(key) ? true : key in overrides ? !overrides[key] : index < DEFAULT_EXPANDED_DAYS,
    [overrides, forcedOpen],
  );

  /** 按当前显示态翻转并写进记忆：本次会话展开的天收起时写「折叠」，之后记忆接管。 */
  const toggle = useCallback(
    (key: string, index: number) => {
      const expandedNow = isExpanded(key, index);
      setForcedOpen((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setOverrides((prev) => ({ ...prev, [key]: expandedNow }));
    },
    [isExpanded],
  );

  /** 本次会话展开某天（`?g=` 定位到一个折叠中的天），不写记忆。
   *  会在渲染期被调用（深链首次挂载即展开，受 prevFocus 守卫），updater 必须幂等：
   *  已在集合里就返回同一引用，避免空更新触发重渲染。 */
  const expand = useCallback((key: string) => {
    setForcedOpen((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
  }, []);

  return { isExpanded, toggle, expand };
}
