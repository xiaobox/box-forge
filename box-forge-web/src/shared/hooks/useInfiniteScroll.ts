import { useEffect, useRef } from "react";

/**
 * 通用懒加载 sentinel：sentinel 进入 root（默认 viewport）时触发 callback。
 *
 * 用于 useInfiniteQuery 的「下滑加载更多」：把它套在底部哨兵 div 上，
 * 让 IntersectionObserver 决定何时 fetchNextPage。
 *
 * @param sentinelRef 哨兵节点 ref
 * @param onIntersect 进入视口时回调（典型：fetchNextPage）。内部用 ref 锁住最新引用，
 *                    所以可以放心传内联函数 — observer 不会因此重挂、漏触发。
 * @param enabled 是否启用（hasNextPage && !isFetchingNextPage）
 * @param rootRef 滚动容器 ref；不传则用浏览器视口
 * @param rootMargin 提前触发距离，默认 200px
 */
export function useInfiniteScroll(
  sentinelRef: React.RefObject<HTMLElement | null>,
  onIntersect: () => void,
  enabled: boolean,
  rootRef?: React.RefObject<HTMLElement | null>,
  rootMargin: string = "200px",
): void {
  // ref 锁住最新 callback：避免 fetching 状态翻转让调用方 useCallback 重建
  // 进而触发 observer disconnect → reconnect 的窗口期漏 IntersectionObserver
  // 初始 fire；observer 一旦挂上就稳定持有，依赖只看 enabled/sentinel/root。
  const cbRef = useRef(onIntersect);
  cbRef.current = onIntersect;

  useEffect(() => {
    if (!enabled) return;
    const target = sentinelRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) cbRef.current();
      },
      { root: rootRef?.current ?? null, rootMargin },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [sentinelRef, enabled, rootRef, rootMargin]);
}
