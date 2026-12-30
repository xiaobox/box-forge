import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Compass } from "lucide-react";
import { useEntranceStagger } from "../../../shared/hooks/useEntranceStagger";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { ForgeShimmer } from "../../../shared/loading";
import { BackToTop } from "../../../shared/components/forge";
import { ProviderIcon } from "../../../shared/components/forge/ProviderIcon";
import { ProjectIcon } from "../../../shared/components/forge/ProjectIcon";
import { onAssetDeleted } from "../../../shared/notifications/cacheInvalidate";
import { resolveSwatchColor } from "../../../shared/projectColors";
import { listModels, modelsQueryKey } from "../../text-to-image/api";
import { useAuthStore } from "../../auth/store";
import { fetchDiscoverFeed, fetchDiscoverStats } from "../api";
import {
  DISCOVER_FEED_QUERY_KEY_PREFIX,
  DISCOVER_QUERY_KEY_PREFIX,
  DISCOVER_STATS_QUERY_KEY,
} from "../queryKeys";
import { useDiscoverSeed } from "../hooks/useDiscoverSeed";
import { useDiscoverTeams } from "../hooks/useDiscoverTeams";
import { useDiscoverProjects } from "../hooks/useDiscoverProjects";
import { useDiscoverTags } from "../hooks/useDiscoverTags";
import { useDiscoverKeywords } from "../hooks/useDiscoverKeywords";
import { useDiscoverFacets } from "../hooks/useDiscoverFacets";
import { useDiscoverLiveStats } from "../hooks/useDiscoverLiveStats";
import { useDiscoverFilters, MAX_SELECTED_MODELS } from "../hooks/useDiscoverFilters";
import { useDiscoverMediaQualityMode } from "../mediaQuality";
import { DiscoverCard } from "../components/DiscoverCard";
import { DiscoverEmpty } from "../components/DiscoverEmpty";
import { DiscoverLightbox } from "../components/DiscoverLightbox";
import { DiscoverStatsChips } from "../components/DiscoverStatsChips";
import { DiscoverFilterBar } from "../components/DiscoverFilterBar";
import type { FacetOption, FacetDropdownProps } from "../components/FacetDropdown";
import type { SearchSuggestion, SearchToken } from "../components/SearchBar";
import type { TagGroup } from "../components/FilterPanel";
import { ReshuffleButton } from "../components/ReshuffleButton";
import { useColumnCount } from "../hooks/useColumnCount";
import {
  assignDiscoverColumns,
  getDiscoverSkeletonAspectRatio,
} from "../galleryLayout";
import type { DiscoverFeedPage, DiscoverItem, TeamBrief } from "../types";
import type { ActiveProject } from "../../../lib/types";

// 后端 le=48;30 给瀑布流提供更连贯的列高分布,同时减少 paint cycles
// (原 18 翻一次只多加 3 列 × 6 行,体感不足)
const PAGE_SIZE = 30;
const IDLE_PREFETCH_DELAY_MS = 1200;
// 约一屏内的卡片走 eager + fetchpriority=high 抢跑;其余维持 lazy(idx 为 feed 全局序号)。
const FIRST_SCREEN_EAGER = 10;
// 搜索框输入 debounce 后再调联想端点,避免每次击键都发请求。
const SEARCH_DEBOUNCE_MS = 250;
// 分面弹层内超过这个选项数才显示「筛选选项」搜索框。
const FACET_SEARCHABLE_THRESHOLD = 12;
// 本地词表联想匹配最多展示几条(与关键词联想的后端返回条数分开约束)。
const MAX_TAG_SUGGESTIONS = 5;

function resolveTeamLabel(teamId: string, teams: TeamBrief[]): string {
  return teams.find((t) => t.id === teamId)?.name ?? teamId;
}

function resolveSecondaryTeamLabel(secondaryId: string, teams: TeamBrief[]): string {
  for (const team of teams) {
    const match = team.secondary_teams?.find((s) => s.id === secondaryId);
    if (match) return `${team.name} / ${match.name}`;
  }
  return secondaryId;
}

/** 反查某个二级团队所属的一级团队 id ——「已选行」取消二级团队时要恢复到父级筛选。 */
function findParentTeamId(secondaryId: string, teams: TeamBrief[]): string | undefined {
  for (const team of teams) {
    if (team.secondary_teams?.some((s) => s.id === secondaryId)) return team.id;
  }
  return undefined;
}

function resolveProjectLabel(projectId: string, projects: ActiveProject[]): string {
  return projects.find((p) => p.id === projectId)?.name ?? projectId;
}

export function DiscoverPage() {
  const { seed, reshuffle } = useDiscoverSeed();
  const mediaQualityMode = useDiscoverMediaQualityMode();
  const [openItem, setOpenItem] = useState<DiscoverItem | null>(null);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);

  const statsQuery = useQuery({
    queryKey: DISCOVER_STATS_QUERY_KEY,
    queryFn: fetchDiscoverStats,
    staleTime: 5 * 60 * 1000,
  });

  // 团队 / 项目字典(用于 token label + 校准 effect)
  const teamsQuery = useDiscoverTeams();
  const projectsQuery = useDiscoverProjects();
  // 智能标签受控词表(用于筛选面板三组 chip + 校准 effect + 联想本地匹配)
  const tagsQuery = useDiscoverTags();
  // 复用当前用户的 models queryKey:与 PromptForm 共享一份 model 列表 (staleTime 30min)
  const modelsQuery = useQuery({
    queryKey: modelsQueryKey(user),
    queryFn: listModels,
    staleTime: 30 * 60 * 1000,
  });

  const displayNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of modelsQuery.data ?? []) {
      map[m.model_id] = m.display_name;
    }
    return map;
  }, [modelsQuery.data]);

  // 在 useDiscoverFilters 调用前先读 URL kind，用于 availableModelIds 按 kind 过滤校准。
  const [searchParams] = useSearchParams();
  const rawKindParam = searchParams.get("kind");
  const kindForAvailable: "all" | "image" | "video" | "digital_human" =
    rawKindParam === "image" || rawKindParam === "video" || rawKindParam === "digital_human"
      ? rawKindParam
      : "all";

  // availableModelIds = stats 里当前 kind 下出现过的 model_id 集;
  // kind 切换后把不属于该 kind 的 model 校准 effect 自动剥离。
  const availableModelIds = useMemo(() => {
    if (!statsQuery.data) return undefined;
    const models =
      kindForAvailable === "all"
        ? statsQuery.data.models
        : statsQuery.data.models.filter((m) => m.kind === kindForAvailable);
    return new Set(models.map((m) => m.model_id));
  }, [statsQuery.data, kindForAvailable]);

  const availableTeamIds = useMemo(
    () => (teamsQuery.data ? new Set(teamsQuery.data.map((t) => t.id)) : undefined),
    [teamsQuery.data],
  );
  const availableSecondaryTeamIds = useMemo(
    () =>
      teamsQuery.data
        ? new Set(
            teamsQuery.data.flatMap((t) =>
              (t.secondary_teams ?? []).map((secondary) => secondary.id),
            ),
          )
        : undefined,
    [teamsQuery.data],
  );
  const availableProjectIds = useMemo(
    () =>
      projectsQuery.data
        ? new Set(projectsQuery.data.map((p) => p.id))
        : undefined,
    [projectsQuery.data],
  );
  const availableTags = useMemo(
    () =>
      tagsQuery.data
        ? new Set(tagsQuery.data.axes.flatMap((axis) => axis.tags.map((t) => t.tag)))
        : undefined,
    [tagsQuery.data],
  );
  // 标签 → 轴 的完整映射,供 useDiscoverFilters 计算每轴上限。
  const tagAxisOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const axis of tagsQuery.data?.axes ?? []) {
      for (const t of axis.tags) map.set(t.tag, axis.axis);
    }
    return map;
  }, [tagsQuery.data]);

  const {
    kind,
    modelIds,
    selectedSet,
    teamIds,
    selectedTeamSet,
    secondaryTeamIds,
    selectedSecondaryTeamSet,
    projectIds,
    selectedProjectSet,
    tags,
    selectedTagSet,
    q,
    qTerms,
    setKind,
    toggleModelId,
    clearModelIds,
    toggleTeamId,
    toggleSecondaryTeamId,
    toggleProjectId,
    clearTeamIds,
    clearProjectIds,
    toggleTag,
    addQueryTerm,
    removeQueryTerm,
    clearAll,
  } = useDiscoverFilters({
    availableModelIds,
    availableTeamIds,
    availableSecondaryTeamIds,
    availableProjectIds,
    availableTags,
    tagAxisOf,
  });
  const modelIdsKey = modelIds.join(",");
  const teamIdsKey = teamIds.join(",");
  const secondaryTeamIdsKey = secondaryTeamIds.join(",");
  const projectIdsKey = projectIds.join(",");
  const tagsKey = tags.join(",");

  // 搜索条草稿 —— 与已生效的 q 完全解耦(q 落成 token,住在搜索条的 token 列表里,
  // 不再回填进输入框):独立本地 state,提交/选中/清空后归零,供下一个词继续打字。
  const [searchDraft, setSearchDraft] = useState("");
  const [debouncedDraft, setDebouncedDraft] = useState("");
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedDraft(searchDraft);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [searchDraft]);
  const keywordsQuery = useDiscoverKeywords(debouncedDraft);

  // 联想 listbox 开合:SearchBar 自己只在「输入变化那一刻 suggestions 非空」时开——
  // 但关键词联想是 debounce 之后异步到达的,那一刻它大概率还是空的。这里补一道:
  // 草稿非空且(不论关键词接口异步到达、还是本地词表匹配算出新结果)suggestions
  // 变为非空时,强制打开。
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);

  useEffect(() => {
    return onAssetDeleted((assetId) => {
      queryClient.setQueriesData(
        { queryKey: DISCOVER_QUERY_KEY_PREFIX },
        (old: unknown) => {
          if (!old || typeof old !== "object" || !("pages" in old)) return old;
          const inf = old as InfiniteData<DiscoverFeedPage>;
          return {
            ...inf,
            pages: inf.pages.map((p) => ({
              ...p,
              items: p.items.filter((it) => String(it.asset_id) !== assetId),
            })),
          };
        },
      );
      // 作品被删 → stats 立刻 invalidate,header 数字下一帧回落
      queryClient.invalidateQueries({ queryKey: DISCOVER_STATS_QUERY_KEY });
    });
  }, [queryClient]);

  const queryKey = useMemo(
    () =>
      [
        ...DISCOVER_FEED_QUERY_KEY_PREFIX,
        {
          seed,
          kind,
          modelIds: modelIdsKey,
          teamIds: teamIdsKey,
          secondaryTeamIds: secondaryTeamIdsKey,
          projectIds: projectIdsKey,
          tags: tagsKey,
          q,
        },
      ] as const,
    [seed, kind, modelIdsKey, teamIdsKey, secondaryTeamIdsKey, projectIdsKey, tagsKey, q],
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
      fetchDiscoverFeed({
        seed,
        cursor: pageParam,
        limit: PAGE_SIZE,
        kind: kind === "all" ? undefined : kind,
        modelIds: modelIds.length > 0 ? modelIds : undefined,
        teamIds: teamIds.length > 0 ? teamIds : undefined,
        secondaryTeamIds: secondaryTeamIds.length > 0 ? secondaryTeamIds : undefined,
        projectIds: projectIds.length > 0 ? projectIds : undefined,
        tags: tags.length > 0 ? tags : undefined,
        q: q || undefined,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    // reshuffle / filter 切换时旧 grid 留住，避免闪屏；新数据到达后整体切换
    placeholderData: keepPreviousData,
  });

  useDiscoverLiveStats();

  const items = useMemo(
    () => data?.pages.flatMap((p) => p.items) ?? [],
    [data],
  );
  // 命中总数只在首页(cursor 为空)响应里计算,翻页响应恒为 null——取第一页的值即可。
  // isPlaceholderData 时 data 其实是切筛选前那份旧查询结果(keepPreviousData 防闪屏),
  // 它的 total 属于旧筛选——搜索条的 token 已经随 URL 立刻切到新筛选,此时绝不能继续挂旧计数,
  // 统一按「计算中…」展示,等新查询数据到达再回填真实数字。
  const total = isPlaceholderData ? undefined : data?.pages[0]?.total ?? null;
  // 顺藤摸瓜:独立于 feed 的请求(GET /discover/facets,筛选参数同一套),作品列表先回、
  // chip 后到;切筛选时 keepPreviousData 留住旧 chip 不闪空,新结果到达再替换。
  // 关键词 ≤6 + 标签 ≤4:与 GuidedChipsRow 自身的单行裁剪（h-7 overflow-hidden）
  // 双保险——数据先瘦身到常规宽屏一行能摆下的量,CSS 裁剪兜住极端情况(窄屏/长中文词)。
  const facetsQuery = useDiscoverFacets({
    seed,
    kind: kind === "all" ? undefined : kind,
    modelIds: modelIds.length > 0 ? modelIds : undefined,
    teamIds: teamIds.length > 0 ? teamIds : undefined,
    secondaryTeamIds: secondaryTeamIds.length > 0 ? secondaryTeamIds : undefined,
    projectIds: projectIds.length > 0 ? projectIds : undefined,
    tags: tags.length > 0 ? tags : undefined,
    q: q || undefined,
  });
  const feedFacets = facetsQuery.data;
  const guidedKeywords = (feedFacets?.keywords ?? []).slice(0, 6);
  const guidedTags = (feedFacets?.tags ?? []).slice(0, 4);

  // 卡片入场 stagger:翻页 append 的新批从该批起算 delay(批内 8 档封顶)
  const delayFor = useEntranceStagger(items.length, items[0]?.asset_id);

  const cols = useColumnCount();

  // 纯派生列分配：按当前 items 从头算一遍最短列。
  // 之前用 ref 做增量 push,同长度 reshuffle / refetch 时会继续持有旧 item 对象
  // (包括旧 display_url),导致"换一批"不换或 modal 打开旧预签名 URL。
  // O(n) 重算对内部瀑布流规模足够轻,且 deterministic,同数据不会视觉抖动。
  const columnAssignment = useMemo(() => assignDiscoverColumns(items, cols), [items, cols]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  // 1500px rootMargin：sentinel 距 viewport 底部还有 ~1.5 屏就开始 fetch（兜底滚得快的情况）
  useInfiniteScroll(
    sentinelRef,
    fetchMore,
    !!hasNextPage && !isFetchingNextPage,
    undefined,
    "1500px",
  );

  // 主动预取一次：first page 加载完后等浏览器空闲再 fetch page 2。
  // 避免进页瞬间把首屏缩略图解码、视频 metadata 和第二页 JSON 抢在同一段主线程。
  const prefetchedRef = useRef(false);
  useEffect(() => {
    if (prefetchedRef.current) return;
    if (isPlaceholderData) return;
    if (data?.pages.length !== 1) return;
    if (!hasNextPage || isFetchingNextPage) return;
    prefetchedRef.current = true;
    let timeoutId: number | null = null;
    let idleId: number | null = null;

    const prefetch = () => {
      void fetchNextPage();
    };

    timeoutId = window.setTimeout(() => {
      timeoutId = null;
      if ("requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(prefetch, { timeout: 4000 });
      } else {
        prefetch();
      }
    }, IDLE_PREFETCH_DELAY_MS);

    return () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (idleId !== null && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [data?.pages.length, hasNextPage, isFetchingNextPage, isPlaceholderData, fetchNextPage]);
  // reshuffle 换 seed / filter 变化时 queryKey 变 → prefetch ref 重置
  useEffect(() => {
    prefetchedRef.current = false;
  }, [seed, kind, modelIdsKey, teamIdsKey, secondaryTeamIdsKey, projectIdsKey, tagsKey, q]);

  const hasActiveFilters =
    kind !== "all" ||
    modelIds.length > 0 ||
    teamIds.length > 0 ||
    secondaryTeamIds.length > 0 ||
    projectIds.length > 0 ||
    tags.length > 0 ||
    q.length > 0;
  const isFeedEmpty = !isLoading && !error && items.length === 0;

  const openLightbox = useCallback((item: DiscoverItem) => {
    setOpenItem(item);
  }, []);
  const closeLightbox = useCallback(() => {
    setOpenItem(null);
  }, []);
  const selectTagFromLightbox = useCallback(
    (tag: string) => {
      toggleTag(tag);
      closeLightbox();
    },
    [toggleTag, closeLightbox],
  );
  const selectKeywordFromLightbox = useCallback(
    (kw: string) => {
      addQueryTerm(kw);
      closeLightbox();
    },
    [addQueryTerm, closeLightbox],
  );

  // ── 筛选面板三组受控词表 chip:直接取 tagsQuery 的全量轴(后端只返回 用途/风格/色调
  // 三轴,「主体」轴已退役),不需要再按轴拆 FacetDropdown。
  const tagGroups = useMemo<TagGroup[]>(
    () =>
      (tagsQuery.data?.axes ?? []).map((axis) => ({
        axis: axis.axis,
        options: axis.tags.map((t) => ({ tag: t.tag, count: t.count })),
      })),
    [tagsQuery.data],
  );

  // ── 模型 / 团队 / 项目三个分面的数据源:模型 ← stats.models(按 kind 过滤);
  // 团队 ← teamsQuery(一级 + children 二级);项目 ← projectsQuery。
  const modelOptions = useMemo<FacetOption[]>(() => {
    const models = statsQuery.data?.models ?? [];
    const filtered = kind === "all" ? models : models.filter((m) => m.kind === kind);
    const visible = filtered.filter((m) => m.count > 0 || selectedSet.has(m.model_id));
    return visible.map((m) => ({
      id: m.model_id,
      label: displayNames[m.model_id] ?? m.model_id,
      count: m.count,
      icon: <ProviderIcon modelId={m.model_id} size={14} />,
    }));
  }, [statsQuery.data, kind, selectedSet, displayNames]);

  const teamOptions = useMemo<FacetOption[]>(
    () =>
      (teamsQuery.data ?? []).map((team) => ({
        id: team.id,
        label: team.name,
        colorHex: resolveSwatchColor(team.color),
        children: (team.secondary_teams ?? []).map((secondary) => ({
          id: secondary.id,
          label: secondary.name,
          colorHex: resolveSwatchColor(secondary.color ?? team.color),
        })),
      })),
    [teamsQuery.data],
  );
  const teamSelected = useMemo(
    () => new Set([...selectedTeamSet, ...selectedSecondaryTeamSet]),
    [selectedTeamSet, selectedSecondaryTeamSet],
  );
  const handleTeamToggle = useCallback(
    (id: string, parentId?: string) => {
      if (parentId) toggleSecondaryTeamId(id, parentId);
      else toggleTeamId(id);
    },
    [toggleSecondaryTeamId, toggleTeamId],
  );

  const projectOptions = useMemo<FacetOption[]>(
    () =>
      (projectsQuery.data ?? []).map((p) => ({
        id: p.id,
        label: p.name,
        colorHex: resolveSwatchColor(p.color),
        icon: <ProjectIcon name={p.name} color={p.color} iconUrl={p.icon_url} decorative />,
      })),
    [projectsQuery.data],
  );

  const modelFacet = useMemo<FacetDropdownProps>(
    () => ({
      label: "模型",
      testId: "facet-model",
      options: modelOptions,
      selected: selectedSet,
      mode: "multi",
      onToggle: toggleModelId,
      onClear: clearModelIds,
      searchable: modelOptions.length > FACET_SEARCHABLE_THRESHOLD,
      maxSelected: MAX_SELECTED_MODELS,
      disabledReason: `最多同时选 ${MAX_SELECTED_MODELS} 个模型`,
    }),
    [modelOptions, selectedSet, toggleModelId, clearModelIds],
  );
  const teamFacet = useMemo<FacetDropdownProps>(
    () => ({
      label: "团队",
      testId: "facet-team",
      options: teamOptions,
      selected: teamSelected,
      mode: "single",
      onToggle: handleTeamToggle,
      onClear: clearTeamIds,
      searchable: teamOptions.length > FACET_SEARCHABLE_THRESHOLD,
    }),
    [teamOptions, teamSelected, handleTeamToggle, clearTeamIds],
  );
  const projectFacet = useMemo<FacetDropdownProps>(
    () => ({
      label: "项目",
      testId: "facet-project",
      options: projectOptions,
      selected: selectedProjectSet,
      mode: "multi",
      onToggle: toggleProjectId,
      onClear: clearProjectIds,
      searchable: projectOptions.length > FACET_SEARCHABLE_THRESHOLD,
    }),
    [projectOptions, selectedProjectSet, toggleProjectId, clearProjectIds],
  );

  // 已生效的非搜索词筛选个数——喂给搜索条「筛选 · N」与面板底部「已选 N 个条件」,
  // 两处口径必须一致(q 单独用 token 展示,不计入这个数)。
  const filterCount =
    tags.length + modelIds.length + teamIds.length + secondaryTeamIds.length + projectIds.length;

  // 搜索条 token 列表:顺序 搜索词(每词一枚)→ 标签 → 模型 → 团队/二级团队 → 项目(spec §5.1)。
  const tokens = useMemo<SearchToken[]>(() => {
    const list: SearchToken[] = [];
    for (const term of qTerms) {
      list.push({
        key: `q-${term}`,
        kind: "q",
        label: term,
        onRemove: () => removeQueryTerm(term),
      });
    }
    for (const tag of tags) {
      list.push({
        key: `tag-${tag}`,
        kind: "tag",
        label: tag,
        onRemove: () => toggleTag(tag),
      });
    }
    for (const modelId of modelIds) {
      list.push({
        key: `model-${modelId}`,
        kind: "model",
        label: displayNames[modelId] ?? modelId,
        onRemove: () => toggleModelId(modelId),
      });
    }
    for (const teamId of teamIds) {
      list.push({
        key: `team-${teamId}`,
        kind: "team",
        label: resolveTeamLabel(teamId, teamsQuery.data ?? []),
        onRemove: () => toggleTeamId(teamId),
      });
    }
    for (const secondaryId of secondaryTeamIds) {
      list.push({
        key: `secondary-${secondaryId}`,
        kind: "secondary_team",
        label: resolveSecondaryTeamLabel(secondaryId, teamsQuery.data ?? []),
        onRemove: () =>
          toggleSecondaryTeamId(
            secondaryId,
            findParentTeamId(secondaryId, teamsQuery.data ?? []),
          ),
      });
    }
    for (const projectId of projectIds) {
      list.push({
        key: `project-${projectId}`,
        kind: "project",
        label: resolveProjectLabel(projectId, projectsQuery.data ?? []),
        onRemove: () => toggleProjectId(projectId),
      });
    }
    return list;
  }, [
    qTerms,
    tags,
    modelIds,
    teamIds,
    secondaryTeamIds,
    projectIds,
    displayNames,
    teamsQuery.data,
    projectsQuery.data,
    removeQueryTerm,
    toggleTag,
    toggleModelId,
    toggleTeamId,
    toggleSecondaryTeamId,
    toggleProjectId,
  ]);

  const handleRemoveLastToken = useCallback(() => {
    const last = tokens[tokens.length - 1];
    if (last) last.onRemove();
  }, [tokens]);

  // 联想候选:关键词(后端联想接口,按 debouncedDraft)+ 词表词本地匹配(按未 debounce
  // 的 searchDraft 直接过滤——纯内存操作不需要 debounce,且要排除已选中的标签)。
  const suggestions = useMemo<SearchSuggestion[]>(() => {
    const keywordSuggestions: SearchSuggestion[] = (keywordsQuery.data?.items ?? []).map(
      (k) => ({ kind: "keyword", value: k.keyword, count: k.count }),
    );
    const trimmedDraft = searchDraft.trim();
    const tagSuggestions: SearchSuggestion[] = [];
    if (trimmedDraft) {
      outer: for (const axis of tagsQuery.data?.axes ?? []) {
        for (const t of axis.tags) {
          if (selectedTagSet.has(t.tag)) continue;
          if (!t.tag.includes(trimmedDraft)) continue;
          tagSuggestions.push({ kind: "tag", value: t.tag, axis: axis.axis });
          if (tagSuggestions.length >= MAX_TAG_SUGGESTIONS) break outer;
        }
      }
    }
    return [...keywordSuggestions, ...tagSuggestions];
  }, [keywordsQuery.data, searchDraft, tagsQuery.data, selectedTagSet]);

  // SearchBar 自己只在「打字那一刻 suggestions 已非空」时开 —— 联想数据是异步到达的
  // (关键词联想接口 debounce 后才回;标签本地匹配也要等 tagsQuery 首次加载完),
  // 到达时刻用户可能已经打完字,SearchBar 内部的开合判断早就跑过了,所以这里补一道:
  // 确保面板是打开的。
  //
  // 重开信号只能是「两个异步数据源本身的身份变了」(keywordsQuery.data / tagsQuery.data
  // 的对象引用) —— 不能拿合并后的 suggestions 数组当信号:它的 useMemo 依赖里含
  // selectedTagSet,任何标签 toggle(FilterPanel chip / 顺藤摸瓜行)都会产生新的
  // suggestions 数组引用,拿它触发重开会导致「Esc 关闭联想后,输入框还留着字时点
  // 任意标签」把联想重新弹开,违反 §5.2「Esc 关闭」。标签选择集变化不产生新的
  // keywordsQuery.data / tagsQuery.data 引用,不会误触发这里。
  // React 官方「渲染期间调整 state」范式,同 FacetDropdown.tsx / DiscoverSearchBox.tsx
  // 先例,不用 effect(react-hooks/set-state-in-effect)。
  const [prevKeywordsData, setPrevKeywordsData] = useState(keywordsQuery.data);
  const [prevTagsData, setPrevTagsData] = useState(tagsQuery.data);
  if (prevKeywordsData !== keywordsQuery.data || prevTagsData !== tagsQuery.data) {
    setPrevKeywordsData(keywordsQuery.data);
    setPrevTagsData(tagsQuery.data);
    if (searchDraft.trim() && suggestions.length > 0) {
      setSuggestionsOpen(true);
    }
  }

  const handleSubmitQuery = useCallback(
    (value: string) => {
      addQueryTerm(value);
      setSearchDraft("");
    },
    [addQueryTerm],
  );
  const handlePickTagSuggestion = useCallback(
    (tag: string, axis: string) => {
      toggleTag(tag, axis);
      setSearchDraft("");
    },
    [toggleTag],
  );
  const handleClearAll = useCallback(() => {
    clearAll();
    setSearchDraft("");
  }, [clearAll]);

  return (
    <div className="gallery-immersive relative isolate min-h-[calc(100vh-64px)]">
      <div className="bg-bg/40 shadow-header-hairline backdrop-blur-sm">
        <div className="mx-auto flex max-w-[2160px] items-center justify-between gap-4 px-4 py-7 sm:px-8 xl:px-12">
          <div className="flex items-center gap-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-surface-2 text-ember-text">
              <Compass size={18} strokeWidth={1.75} />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                · discover
              </p>
              <h1 className="font-display text-xl font-bold tracking-tight text-fg">
                发现
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <DiscoverStatsChips
              stats={statsQuery.data}
              isLoading={statsQuery.isLoading}
              isError={statsQuery.isError}
            />
            <ReshuffleButton
              onClick={reshuffle}
              disabled={isLoading || isPlaceholderData || isFeedEmpty}
              disabledReason={isFeedEmpty ? "当前筛选下没有作品" : undefined}
            />
          </div>
        </div>
      </div>

      <DiscoverFilterBar
        tokens={tokens}
        draft={searchDraft}
        onDraftChange={setSearchDraft}
        onSubmitQuery={handleSubmitQuery}
        onPickTagSuggestion={handlePickTagSuggestion}
        onRemoveLastToken={handleRemoveLastToken}
        onClearAll={handleClearAll}
        suggestions={suggestions}
        suggestionsOpen={suggestionsOpen}
        onSuggestionsOpenChange={setSuggestionsOpen}
        total={total}
        guidedKeywords={guidedKeywords}
        guidedTags={guidedTags}
        onPickKeyword={addQueryTerm}
        onPickTag={toggleTag}
        kind={kind}
        onKindChange={setKind}
        tagGroups={tagGroups}
        selectedTags={selectedTagSet}
        onToggleTag={toggleTag}
        modelFacet={modelFacet}
        teamFacet={teamFacet}
        projectFacet={projectFacet}
        filterCount={filterCount}
      />

      <div
        data-discover-gallery-rail
        data-media-quality-mode={mediaQualityMode}
        className="mx-auto max-w-[2160px] px-4 py-6 sm:px-8 xl:px-12"
      >
        {isLoading && (
          <div className="flex items-start gap-2">
            {Array.from({ length: cols }).map((_, ci) => (
              <div
                key={ci}
                className="flex min-w-0 flex-1 flex-col gap-2"
              >
                {Array.from({ length: Math.ceil(10 / cols) }).map((_, ri) => (
                  <ForgeShimmer
                    key={ri}
                    style={{
                      animationDelay: `${(ci + ri * cols) * 60}ms`,
                      aspectRatio: getDiscoverSkeletonAspectRatio(ci + ri * cols),
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        {error && (
          <div className="py-24 text-center text-sm text-error">
            加载失败：{(error as Error).message}
          </div>
        )}
        {isFeedEmpty && (
          <DiscoverEmpty
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearAll}
            query={q || undefined}
          />
        )}

        {items.length > 0 && (
          <div
            className={
              "flex items-start gap-2 transition-opacity duration-medium ease-move " +
              (isPlaceholderData ? "pointer-events-none opacity-40" : "opacity-100")
            }
            aria-busy={isPlaceholderData || undefined}
          >
            {columnAssignment.map((bucket, ci) => (
              <div
                key={ci}
                data-discover-masonry-column
                className="flex min-w-0 flex-1 flex-col gap-2"
              >
                {bucket.map(({ item, idx }) => (
                  <div
                    key={item.asset_id}
                    className="forge-rise"
                    style={
                      {
                        // 入场 stagger:批内 8 档封顶,新页从该批起算(lib/entranceStagger.ts)
                        "--rise-delay": `${delayFor(idx)}ms`,
                        // Skip layout/paint for off-screen items —— 瀑布列纵向高度可观,翻 3+ 页后
                        // 视口外卡片不参与 paint。`auto 260px 330px` 是粗估初值(横向窄于 Library 卡),
                        // 浏览器首次进视口实测后切实测值,后续滚动不再过估高度。
                        contentVisibility: "auto",
                        containIntrinsicSize: "auto 260px 330px",
                      } as React.CSSProperties
                    }
                  >
                    <DiscoverCard
                      item={item}
                      mediaQualityMode={mediaQualityMode}
                      eagerFirstScreen={idx < FIRST_SCREEN_EAGER}
                      onOpen={openLightbox}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div ref={sentinelRef} className="h-12" aria-hidden />
        {isFetchingNextPage && (
          <div className="mt-4 flex items-start gap-2">
            {Array.from({ length: cols }).map((_, ci) => (
              <ForgeShimmer
                key={ci}
                className="min-w-0 flex-1"
                style={{
                  animationDelay: `${ci * 60}ms`,
                  aspectRatio: getDiscoverSkeletonAspectRatio(ci),
                }}
              />
            ))}
          </div>
        )}
        {!isLoading && !hasNextPage && items.length > 0 && (
          <p className="mt-8 text-center text-2xs text-fg-subtle">
            到底了 · 共 {items.length} 件
          </p>
        )}
      </div>

      {openItem && (
        <DiscoverLightbox
          item={openItem}
          onClose={closeLightbox}
          onSelectTag={selectTagFromLightbox}
          onSelectKeyword={selectKeywordFromLightbox}
        />
      )}

      <BackToTop />
    </div>
  );
}
