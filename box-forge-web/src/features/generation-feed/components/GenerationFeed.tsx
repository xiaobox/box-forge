import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getGeneration } from "../../text-to-image/api";
import { claimFirstSuccessCelebration } from "../../../lib/celebration";
import { prefersReducedMotion } from "../../../lib/motion";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import type { Generation, GenerationKind } from "../../../lib/types";
import { isFeedVisible } from "../../../shared/generations/feedVisibility";
import { MAX_IN_FLIGHT_GENERATIONS, useInFlightGenerations } from "../../../shared/generations/inFlight";
import { isGenerationInFlight } from "../../../shared/generations/routes";
import { ForgeShimmer } from "../../../shared/loading";
import { useGenerationFeed } from "../hooks/useGenerationFeed";
import { dayKeyOf } from "../lib/dayGroups";
import { assignSlots, slotsEqual } from "../lib/hearthSlots";
import { Hearth } from "./Hearth";
import { HistoryByDay } from "./HistoryByDay";

const CELEBRATION_MS = 1200;

interface Props {
  kinds: readonly GenerationKind[];
  /** 失败 tile「再试一次」落到的生成页路径。 */
  retryPath: string;
  /** 出炉记录按天折叠的记忆键，各生成页一把。 */
  storageKey: string;
  /** `?g=`：滚到并高亮该卡；不在已加载页时用详情钉顶。 */
  focusId?: string | null;
  emptyState: ReactNode;
  /** 空炉位点击（页面用来聚焦提示词框）。 */
  onEmptySlotClick?: () => void;
}

/**
 * 生成页右栏（spec 2026-08-27-hearth-and-history §3）：上面炉台（只放在途，含别的页面开的任务），
 * 下面出炉记录（按天折叠的终态作品）。在途 tile 报终态后先用其最新行原位渲染（terminalOverrides），
 * 再失效 feed 让列表拿到 output_assets。
 */
export function GenerationFeed({ kinds, retryPath, storageKey, focusId, emptyState, onEmptySlotClick }: Props) {
  const queryClient = useQueryClient();
  const { rows, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useGenerationFeed({ kinds });
  const inFlightQuery = useInFlightGenerations();
  const [overrides, setOverrides] = useState<Record<string, Generation>>({});
  const [landedIds, setLandedIds] = useState<Set<string>>(() => new Set());
  const [celebratingId, setCelebratingId] = useState<string | null>(null);
  const [holdingIds, setHoldingIds] = useState<ReadonlySet<string>>(() => new Set<string>());

  const handleTerminal = useCallback(
    (latest: Generation, opts: { witnessed: boolean }) => {
      setOverrides((prev) => ({ ...prev, [latest.id]: latest }));
      setHoldingIds((prev) => {
        if (!prev.has(latest.id)) return prev;
        const next = new Set(prev);
        next.delete(latest.id);
        return next;
      });
      const success =
        (latest.status === "succeeded" || latest.status === "partial") && latest.output_asset_ids.length > 0;
      if (opts.witnessed && success && !prefersReducedMotion()) {
        setLandedIds((prev) => new Set(prev).add(latest.id));
        if (latest.status === "succeeded" && claimFirstSuccessCelebration()) setCelebratingId(latest.id);
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.generationFeed.key });
    },
    [queryClient],
  );

  useEffect(() => {
    if (!celebratingId) return;
    const t = window.setTimeout(() => setCelebratingId(null), CELEBRATION_MS);
    return () => window.clearTimeout(t);
  }, [celebratingId]);

  // override 只是「服务端行还没追上」期间的原位占位——终态回包不带 output_assets（详情轮询
  // 端点不组装预览），一旦 feed 重拉带回真行（含归属/删除同步），必须让服务端行接管，
  // 否则卡片永远拿不到 assetPreview，删除后也会一直指着已软删的 asset。这里剪掉已追上的
  // override 条目（纯内存卫生——display 已按服务端行终态与否忽略 override，剪不剪不影响
  // 正确性）；用 React 官方「渲染期间调整 state」范式（比对 rows 引用变化）而非 useEffect，
  // 避免 react-hooks/set-state-in-effect：只在真有可剪的时才 setState，防止空更新触发无限重渲染。
  const [prevRows, setPrevRows] = useState(rows);
  if (prevRows !== rows) {
    setPrevRows(rows);
    const staleIds = Object.keys(overrides).filter((id) => {
      const serverRow = rows.find((r) => r.id === id);
      return serverRow && !isGenerationInFlight(serverRow);
    });
    if (staleIds.length > 0) {
      setOverrides((prev) => {
        const next = { ...prev };
        for (const id of staleIds) delete next[id];
        return next;
      });
    }
  }

  // 炉台的在途集合是全 kind 的（别的页面开的任务也占炉位），但它的缓存空闲不轮询、
  // 最慢 5s 才跟进：只信它的话，刚出炉的任务会继续占着炉位，结果卡也就落不进出炉记录。
  // 本地已知终态的 id（tile 刚报的 override / 本页服务端行已终态）一律视为已出炉。
  const settledIds = useMemo(() => {
    const ids = new Set(Object.keys(overrides));
    for (const r of rows) if (!isGenerationInFlight(r)) ids.add(r.id);
    return ids;
  }, [overrides, rows]);
  const inFlightRows = useMemo(
    () =>
      (inFlightQuery.data ?? [])
        .filter((g) => isGenerationInFlight(g) && !settledIds.has(g.id))
        .sort((a, b) => (a.created_at < b.created_at ? -1 : 1)),
    [inFlightQuery.data, settledIds],
  );

  // ?g= 不在已加载页：用详情钉顶（火焰「查看」/ 通知点击指向的老任务）。
  const focusInRows = focusId ? rows.some((r) => r.id === focusId) : true;
  const pinnedQuery = useQuery({
    queryKey: [...QUERY_KEYS.generationDetail.key, focusId],
    queryFn: () => getGeneration(focusId!),
    enabled: Boolean(focusId) && !isLoading && !focusInRows,
  });
  // focusInRows 一旦转真（目标行进了已加载页），钉顶槽必须让位——TanStack Query 在
  // enabled 转 false 后仍保留 pinnedQuery.data（不是清空），若这里不跟着判 focusInRows
  // 会让详情行（无 output_assets）永久钉在服务端行前面，服务端行的归属/删除同步永远
  // 露不出来。focusInRows 进 deps 保证目标行进列表的那一刻这个 memo 重新求值。
  const pinned = useMemo(() => {
    if (focusInRows) return null;
    const g = pinnedQuery.data;
    if (!g || !kinds.includes(g.kind) || !isFeedVisible(g)) return null;
    return g;
  }, [pinnedQuery.data, kinds, focusInRows]);

  const display = useMemo(() => {
    // override 只在服务端行仍在途时生效——服务端行一旦终态（refetch 追上），以它为准。
    const merged = rows
      .map((r) => (isGenerationInFlight(r) ? (overrides[r.id] ?? r) : r))
      .filter(isFeedVisible);
    if (!pinned) return merged;
    const pinnedDisplay = isGenerationInFlight(pinned) ? (overrides[pinned.id] ?? pinned) : pinned;
    // 钉顶槽的 override 替换同样可能落地终态但产物全空（isFeedVisible 判否）——按 merged
    // 同款规则复查，不可见就整槽丢弃，别渲染空卡也别把 emptyState 判断带偏。
    if (!isFeedVisible(pinnedDisplay)) return merged;
    return [pinnedDisplay, ...merged.filter((r) => r.id !== pinned.id)];
  }, [rows, overrides, pinned]);

  // 完成编排的所有权归 tile：worker 发完 SSE done 紧接着发用户通知，useNotificationStream 失效
  // ["generations"] 前缀，feed 重拉在 100–300ms 后就把服务端行带回成 succeeded —— 正落在
  // FeedInFlightTile 的 760ms hold 中间。若这里跟着服务端状态切分支，tile 会被卸载、hold 定时器
  // 被 cleanup 清掉，onTerminal 永不触发：forge-land 与首次成功 burst 一起丢（spec §7 #2，
  // 而通知流是常连的，等于必然发生）。所以在途 tile 一挂出就登记进 holdingIds，直到它自己报终态
  // 才让位；期间即便服务端行已终态也继续渲染同一个 key 的 tile 实例（sawActiveRef 保持 true），
  // 把当前行传进去让 useGenerationProgress 自己看到终态、跑完 hold 再回调。hold 中的 id 也保住
  // 炉位（assignSlots 的 holdingIds 参数），别的任务不能把正在收环的这一炉挤掉。
  // 用「渲染期间调整 state」范式（同上面 prevRows 剪枝）而非 useEffect：react-hooks/set-state-in-effect
  // 禁止在 effect 里做，且 effect 慢一拍会先漏出一帧结果卡。集合不变时不 setState，防空更新循环。
  // 只登记本页 kind 的行：异类炉位不订 SSE、没有完成编排，登记了反而会把炉位卡住。
  // 炉位分配（slotIds）也在渲染期收敛，声明提到 hold 登记之前——登记要读上一帧的炉位。
  const [slotIds, setSlotIds] = useState<(string | null)[]>(() =>
    Array<string | null>(MAX_IN_FLIGHT_GENERATIONS).fill(null),
  );
  // 两个集合都 useMemo：它们是下游 historyRows / slotIdSet 的 memo 依赖，每帧新建会让那些 memo 形同虚设。
  const holdingNext = useMemo(() => {
    const next = new Set<string>();
    for (const g of [...inFlightRows, ...display]) {
      if (!kinds.includes(g.kind)) continue;
      // hold 只认「上一帧真占着炉位」的 id：软上限竞态下多出来的那个在途任务没有炉位，
      // 也就没有 tile 会替它报终态。它在服务端出炉后若还认 hold，就会被永久扣在炉台上——
      // 既进不了出炉记录，炉台也一直挂着 +1，直到别的炉位空出来才轮到它。
      if (isGenerationInFlight(g) || (holdingIds.has(g.id) && slotIds.includes(g.id))) {
        next.add(g.id);
      }
    }
    return next;
  }, [inFlightRows, display, kinds, holdingIds, slotIds]);
  if (
    holdingNext.size !== holdingIds.size ||
    [...holdingNext].some((id) => !holdingIds.has(id))
  ) {
    setHoldingIds(holdingNext);
  }

  // 在位者仍在途或在 hold 中就保住炉位，否则释放给排队的下一炉——位置稳定，任务出炉不会让
  // 邻居横向跳（slotsEqual 守卫，只在真变化时 setState）。已登记 hold 的 id 不再从在途列表
  // 重复传：assignSlots 对两个入参各遍历一次，同一个填不下的 id 会被记进 overflow 两次，
  // 炉台的「在途 N」随即虚高（4 个在途显示成 5）。
  const assignment = useMemo(
    () =>
      assignSlots(
        slotIds,
        inFlightRows.filter((g) => !holdingNext.has(g.id)).map((g) => g.id),
        holdingNext,
        MAX_IN_FLIGHT_GENERATIONS,
      ),
    [slotIds, inFlightRows, holdingNext],
  );
  if (!slotsEqual(assignment.slots, slotIds)) setSlotIds(assignment.slots);

  // 炉位 id → 行：display 排在后面覆盖 —— 本页 kind 的行在 hold 期间要用 override（终态行）
  // 渲染，让 tile 自己看到终态、跑完 hold 再报告。
  const rowById = useMemo(() => {
    const map = new Map<string, Generation>();
    for (const g of inFlightRows) map.set(g.id, g);
    for (const g of display) map.set(g.id, g);
    return map;
  }, [inFlightRows, display]);
  const slotRows = assignment.slots.map((id) => (id === null ? null : (rowById.get(id) ?? null)));
  const slotIdSet = useMemo(
    () => new Set(assignment.slots.filter((id): id is string => id !== null)),
    [assignment.slots],
  );

  // 出炉记录 = display 去掉在炉台上的（炉位占位 / hold 中）与仍在途的行。
  const historyRows = useMemo(
    () =>
      display.filter((g) => !slotIdSet.has(g.id) && !holdingNext.has(g.id) && !isGenerationInFlight(g)),
    [display, slotIdSet, holdingNext],
  );
  const focusRow = focusId ? historyRows.find((g) => g.id === focusId) : undefined;
  const focusDayKey = focusRow ? dayKeyOf(focusRow.created_at) : null;

  // 定位高亮（mirror 我的作品 ?focus=）：找到 DOM 才记 ref，fresh data 到达前持续重试；不清 ?g=。
  // 目标行所在的天若默认折叠，focusDayKey 会在同一次提交里把它展开，rAF 回调跑时节点已在。
  const focusAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || focusAppliedRef.current === focusId) return;
    const raf = requestAnimationFrame(() => {
      const el = document.querySelector(`[data-feed-id="${focusId}"]`) as HTMLElement | null;
      if (!el) return;
      focusAppliedRef.current = focusId;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("forge-focus-ring");
      window.setTimeout(() => el.classList.remove("forge-focus-ring"), 2000);
    });
    return () => cancelAnimationFrame(raf);
  }, [focusId, display]);

  // 整页被 isFeedVisible 过滤空、useGenerationFeed 正在自动续拉下一页时不能判空——
  // 否则用户先看到一帧「还没有作品」再被列表顶掉。!hasNextPage 是关键的第三个条件：
  // 首页刚落地那一次渲染 isLoading 与 isFetchingNextPage 都已转 false，但自动续拉的
  // effect 还没来得及把 isFetchingNextPage 拉回 true——只要 hasNextPage 仍真，说明服务端
  // 还有页没拉完，这一帧也不该判空。
  const historyEmpty = !isLoading && !isFetchingNextPage && !hasNextPage && historyRows.length === 0;
  // 同一段窗口里也不能只留一片空白（空的出炉记录只有时间轨 + 「继续翻炉…」）：还有下一页没拉完
  // 就继续显示首拉那套骨架，等真行落地再换成网格。**必须按 rows（feed 自身的可见行）判空，
  // 不能按 historyRows**——historyRows 已经把炉台占着的 / hold 中的行剔掉了，可能永远是 0
  // 哪怕 rows 非空（例如整页 20 条只有 1 条在途、其余 19 条产物已删）。useGenerationFeed 的
  // 自动续拉门槛是 `rows.length > 0` 才不续拉,若这里用 historyRows 会两头卡死：骨架不退场
  // （因为 historyRows 一直是 0），HistoryByDay（连同 sentinel）也就永远不挂载，滚动触发
  // 续拉的入口跟着消失，形成死锁。
  const showSkeleton = isLoading || (rows.length === 0 && hasNextPage);

  return (
    <div>
      <Hearth
        slots={slotRows}
        overflow={assignment.overflow.length}
        limit={MAX_IN_FLIGHT_GENERATIONS}
        pageKinds={kinds}
        onTerminal={handleTerminal}
        onEmptySlotClick={onEmptySlotClick}
      />
      {showSkeleton ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <ForgeShimmer key={i} className="aspect-video rounded-xl" />
          ))}
        </div>
      ) : historyEmpty ? (
        emptyState
      ) : (
        <HistoryByDay
          rows={historyRows}
          retryPath={retryPath}
          storageKey={storageKey}
          landedIds={landedIds}
          celebratingId={celebratingId}
          focusDayKey={focusDayKey}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
        />
      )}
    </div>
  );
}
