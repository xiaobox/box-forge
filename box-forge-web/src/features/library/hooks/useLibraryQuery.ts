import { useEffect, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { listGenerations, type GenerationKindFilter } from "../api";
import type { Generation } from "../api";
import { LIBRARY_PROJECT_FACETS_QUERY_KEY, LIBRARY_QUERY_KEY_PREFIX } from "../queryKeys";
import { onAssetDeleted } from "../../../shared/notifications/cacheInvalidate";
import type { DateFilter, KindFilter, SourceFilter } from "../components/LibraryFilters";

const PAGE_SIZE = 40;

function kindFilterToServer(f: KindFilter): GenerationKindFilter[] | undefined {
  if (f === "all") return undefined;
  if (f === "image") return ["text_to_image"];
  if (f === "digital_human") return ["digital_human"];
  if (f === "audio") return ["text_to_speech"];
  if (f === "text") return ["text_generation"];
  // 视频包含 t2v + i2v，不含 digital_human（数字人独立分类）
  return ["text_to_video", "image_to_video"];
}

function dateFilterToSince(f: DateFilter): string | undefined {
  if (f === "all") return undefined;
  const now = Date.now();
  if (f === "today") return new Date(now - 86_400_000).toISOString();
  if (f === "week") return new Date(now - 7 * 86_400_000).toISOString();
  if (f === "month") return new Date(now - 30 * 86_400_000).toISOString();
  return undefined;
}

/**
 * LibraryPage 的数据层：
 * - 拥有 kindFilter / dateFilter / sourceFilter 等 state（暴露 setter 让 LibraryFilters 受控）
 * - useInfiniteQuery + 8s 兜底 refetch
 * - SSE asset_deleted → 摘除所有 [generations,*] cache 中的 assetId
 * - ?focus=<assetId> URL → scrollIntoView + forge-focus-ring 1.5s
 * - 派生 filtered / assetEntries / totalAssets
 */
export function useLibraryQuery({
  allowText = true,
  allowCanvasSource = false,
}: { allowText?: boolean; allowCanvasSource?: boolean } = {}) {
  const [selectedKind, setKindFilter] = useState<KindFilter>("all");
  // 「文本」分类只对开通画布的用户显示：会话中途被关画布时，停在「文本」的筛选按「全部」算（查询与高亮同一个值）
  const kindFilter: KindFilter = !allowText && selectedKind === "text" ? "all" : selectedKind;
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [selectedSource, setSourceFilter] = useState<SourceFilter>("all");
  // 「来源」一组与「文本」分类同一口径：会话中途被关画布时，停在「画布」的来源按「全部」算
  const sourceFilter: SourceFilter =
    !allowCanvasSource && selectedSource === "canvas" ? "all" : selectedSource;
  const origin = sourceFilter === "canvas" ? ("canvas" as const) : undefined;

  const serverKinds = useMemo(() => kindFilterToServer(kindFilter), [kindFilter]);
  const since = useMemo(() => dateFilterToSince(dateFilter), [dateFilter]);
  const projectIds = useMemo(
    () => (projectId ? [projectId] : undefined),
    [projectId],
  );

  const queryKey = useMemo(
    () => [...LIBRARY_QUERY_KEY_PREFIX, { kinds: serverKinds, since, projectIds, origin }] as const,
    [serverKinds, since, projectIds, origin],
  );

  const {
    data,
    isLoading,
    isPlaceholderData,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      listGenerations({
        limit: PAGE_SIZE,
        before: pageParam?.before,
        before_id: pageParam?.before_id,
        since,
        kind: serverKinds,
        project_ids: projectIds,
        origin,
        // Library 是 asset 视图：零产物行（失败/产物全删/运行中）永不展示，
        // 却会占满 keyset 页面把真作品挤出前几页（生产实测「全部」前两页
        // 80 条全空 → 空态 + sentinel 不渲染 → 翻页死锁）。推到服务端过滤。
        has_outputs: true,
      }),
    initialPageParam: undefined as
      | { before: string; before_id: string }
      | undefined,
    getNextPageParam: (lastPage) => {
      // 不足一页 = 翻到底；满页时拿当页最末项 (created_at, id) 当下一次二元
      // keyset cursor —— 只传 created_at 的话等值时间戳的行会被整体跳过/重复
      if (lastPage.length < PAGE_SIZE) return undefined;
      const last = lastPage[lastPage.length - 1];
      if (!last) return undefined;
      return { before: last.created_at, before_id: last.id };
    },
    // 占位满足 v5 类型要求（maxPages 生效需要提供 getPreviousPageParam）。
    // 被 maxPages 逐出的旧页目前没有 UI 消费方去"翻回上一页"，暂不支持。
    getPreviousPageParam: () => undefined,
    // 兜底刷新:SSE 通知流(useNotificationStream)在生成完成事件时已用默认
    // active 失效立即重拉挂载中的 ["generations"] query,delete sync 走
    // onAssetDeleted 跨 tab 桥;refetchInterval 仅在 SSE 漏 / 网络抖动时兜底,
    // 拉长到 5min 纯兜底(正常路径不靠这条 interval)
    refetchInterval: 300_000,
    // 长会话反复翻页会堆积无限增长的 pages 数组；8 页(320 条)封顶控制内存 +
    // refetch 放大面(v5 原生支持，超出时逐出最旧页，靠上面 getPreviousPageParam 兜底翻回)
    maxPages: 8,
    // 切换 kind/since filter 时旧 grid 留住，避免闪屏；新数据到达后整体切换
    placeholderData: keepPreviousData,
  });

  // 主动预取一次：first page 加载完后立即 fetch page 2，让进页瞬间就有 1 屏 buffer。
  // 后续翻页交给 sentinel + 1200px rootMargin。不做 chain prefetch。
  const prefetchedRef = useRef(false);
  useEffect(() => {
    if (prefetchedRef.current) return;
    if (isPlaceholderData) return;
    if (data?.pages.length !== 1) return;
    if (!hasNextPage || isFetchingNextPage) return;
    prefetchedRef.current = true;
    void fetchNextPage();
  }, [data?.pages.length, hasNextPage, isFetchingNextPage, isPlaceholderData, fetchNextPage]);
  // filter 变化时 queryKey 变 → prefetch ref 重置
  useEffect(() => {
    prefetchedRef.current = false;
  }, [serverKinds, since, projectIds, origin]);

  const queryClient = useQueryClient();

  useEffect(() => {
    return onAssetDeleted((assetId) => {
      // 单图删除：从所有 [generations,*] cache 里把这个 assetId 摘掉。
      // 包含本页 InfiniteData / Modal InfiniteData / Home Generation[]。
      // 删作品后某项目作品数可能归零 → 让 facet chip 下一帧回落。
      queryClient.invalidateQueries({ queryKey: LIBRARY_PROJECT_FACETS_QUERY_KEY });
      queryClient.setQueriesData(
        { queryKey: ["generations"] },
        (old: unknown) => {
          if (!old) return old;
          if (Array.isArray(old)) {
            return (old as Generation[]).map((g) =>
              g.output_asset_ids.includes(assetId)
                ? { ...g, output_asset_ids: g.output_asset_ids.filter((a) => a !== assetId) }
                : g,
            );
          }
          if (typeof old === "object" && "pages" in (old as object)) {
            const inf = old as InfiniteData<Generation[]>;
            return {
              ...inf,
              pages: inf.pages.map((p) =>
                p.map((g) =>
                  g.output_asset_ids.includes(assetId)
                    ? {
                        ...g,
                        output_asset_ids: g.output_asset_ids.filter((a) => a !== assetId),
                      }
                    : g,
                ),
              ),
            };
          }
          return old;
        },
      );
    });
  }, [queryClient]);

  const generations = useMemo(() => data?.pages.flat() ?? [], [data]);

  const [searchParams, setSearchParams] = useSearchParams();
  const focusId = searchParams.get("focus");
  const focusAppliedRef = useRef<string | null>(null);
  const focusRafRef = useRef<number | null>(null);
  const focusRingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusId) return;
    if (focusAppliedRef.current === focusId) return;
    if (!data) return;

    // 关键：只在**找到 DOM 时**才 set ref。
    // 用户点通知进 library 时 useInfiniteQuery 会先返回 cached 旧 data（不含
    // 刚生成的 asset），fresh data 几百 ms 后到。若找不到就 set ref，fresh
    // data 触发 effect 时会 early-return —— 通知 deep link 永远不定位。
    // 不 set ref 让 effect 跟着 data 变化继续重试，直到 DOM 出现或用户离页。
    focusRafRef.current = requestAnimationFrame(() => {
      focusRafRef.current = null;
      const el = document.querySelector(
        `[data-asset-id="${focusId}"]`,
      ) as HTMLElement | null;
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("forge-focus-ring");
      focusAppliedRef.current = focusId;
      // URL focus 参数定位成功后即时清。原先放在 1.5s timer 里：用户在 timer
      // 触发前切走页面的话，timer 会把**当前页面**（可能已是 /t2v?g=xxx）的
      // search 清空，断掉恢复链。
      setSearchParams({}, { replace: true });
      focusRingTimerRef.current = window.setTimeout(() => {
        focusRingTimerRef.current = null;
        el.classList.remove("forge-focus-ring");
      }, 1500);
    });

    return () => {
      if (focusRafRef.current !== null) {
        cancelAnimationFrame(focusRafRef.current);
        focusRafRef.current = null;
      }
    };
  }, [focusId, data, setSearchParams]);

  // 高亮收尾 timer 只在 unmount 取消。不能放进上面 effect 的 cleanup：
  // data 刷新触发的 effect 重跑会把还没到点的 class 移除一并取消掉。
  useEffect(() => {
    return () => {
      if (focusRingTimerRef.current !== null) {
        window.clearTimeout(focusRingTimerRef.current);
        focusRingTimerRef.current = null;
      }
    };
  }, []);

  const filtered = useMemo(
    () => generations.filter((g) => g.output_asset_ids.length > 0),
    [generations],
  );

  // 防御：已拉到的页经前端过滤后全空、但服务端还有下一页时继续翻。
  // LibraryPage 的 sentinel 只在 filtered 非空时渲染 —— 若前几页全是
  // 零产物行（服务端 has_outputs 过滤失效 / 拉取与删除的竞态），空态会
  // 把翻页卡死。hasNextPage=false 自然终止，不会无限循环。
  useEffect(() => {
    if (isLoading || isPlaceholderData || isFetchingNextPage) return;
    if (!hasNextPage) return;
    if (filtered.length > 0) return;
    if (generations.length === 0) return; // 首页未到，交给 useInfiniteQuery 本身
    void fetchNextPage();
  }, [
    isLoading,
    isPlaceholderData,
    isFetchingNextPage,
    hasNextPage,
    filtered.length,
    generations.length,
    fetchNextPage,
  ]);

  const assetEntries = useMemo(
    () =>
      filtered.flatMap((g) =>
        g.output_asset_ids.map((assetId) => ({
          assetId: String(assetId),
          generation: g,
          assetPreview: g.output_assets?.find((a) => a.asset_id === String(assetId)),
        })),
      ),
    [filtered],
  );

  const totalAssets = assetEntries.length;

  return {
    kindFilter,
    setKindFilter,
    dateFilter,
    setDateFilter,
    projectId,
    setProjectId,
    sourceFilter,
    setSourceFilter,
    isLoading,
    isPlaceholderData,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    generations,
    filtered,
    assetEntries,
    totalAssets,
  };
}
