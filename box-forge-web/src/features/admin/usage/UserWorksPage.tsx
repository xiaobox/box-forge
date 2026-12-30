import { useCallback, useMemo, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AssetCard } from "../../library/components/AssetCard";
import { useLibraryViewMode } from "../../library/hooks/useLibraryViewMode";
import { useAuthStore } from "../../auth/store";
import { BackToTop, EmptyState, Tag } from "../../../shared/components/forge";
import { ForgeShimmer } from "../../../shared/loading";
import { useInfiniteScroll } from "../../../shared/hooks/useInfiniteScroll";
import { useUsageStats } from "./hooks/useUsageStats";
import { useUserWorks } from "./hooks/useUserWorks";
import { useActiveProjects } from "./hooks/useActiveProjects";
import { WorksFilterToolbar } from "./components/WorksFilterToolbar";
import {
  activeProjectToWorksProject,
  worksDateToSince,
  worksKindToServer,
  type WorksDateFilter,
  type WorksKindFilter,
  type WorksProject,
} from "./components/worksFilters";
import type { WorkUser } from "./components/UserWorkSwitcher";
import { UserWorksHeader } from "./components/UserWorksHeader";
import { useDebouncedValue } from "../../canvas/hooks/useDebouncedValue";
import { useUsageMembers } from "./hooks/useUsageMembers";
import { mergeWorkUsers } from "./components/workUsers";
import { DisabledMemberCanvases, MemberCanvasesPending, UserCanvasesGrid } from "./UserCanvasesGrid";
import { isMemberOutOfScope } from "./api";
import { userMessage } from "../../../lib/userMessage";
import type { WorksView } from "./components/UserWorksHeader";
import { cameFromUsage } from "../../../shared/generations/routes";

/** 角色枚举 → 中文（roles.ts 的 roleLabel 对 member 返 null，这里补全覆盖）。 */
function localizedRole(role: string): string {
  if (role === "system_admin") return "系统管理员";
  if (role === "team_admin") return "团队管理员";
  return "成员";
}

const FIRST_SCREEN_EAGER = 10;

export function UserWorksPage() {
  const { userId = "" } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  // 该页展示的全部作品都属于 userId;只有查看自己作品时才算「我的」→ 预览弹层
  // 显示「再次生成」,否则显示「做同款」。
  const isMine = useAuthStore((s) => s.user?.id) === userId;
  // 「作品 / 画布」页签（spec §10.4）：只有画布管理员看得到，页签记在地址里（只读页「返回」直达画布页签，D46）
  const canvasAdmin = useAuthStore((s) => s.user?.canvas_admin === true);
  const systemAdmin = useAuthStore((s) => s.user?.role === "system_admin");
  const [params, setParams] = useSearchParams();
  // 入口状态（是否从使用统计进来）：同页的替换跳转都带下去，「使用统计」的后退才不会退化
  const location = useLocation();
  const entryState: unknown = location.state;
  const view: WorksView = canvasAdmin && params.get("view") === "canvases" ? "canvases" : "works";
  const setView = useCallback(
    (next: WorksView) =>
      setParams(
        (prev) => {
          const nextParams = new URLSearchParams(prev);
          if (next === "canvases") nextParams.set("view", "canvases");
          else nextParams.delete("view");
          return nextParams;
        },
        { replace: true, state: entryState },
      ),
    [setParams, entryState],
  );
  // 切换器输入的搜索词 → 范围内成员（含零产出，D47）
  const [memberQuery, setMemberQuery] = useState("");
  const memberSearch = useDebouncedValue(memberQuery.trim(), 250);
  const { data: members } = useUsageMembers(memberSearch);

  const [kind, setKind] = useState<WorksKindFilter>("all");
  const [date, setDate] = useState<WorksDateFilter>("all");
  const [projectId, setProjectId] = useState<string | null>(null);
  const { viewMode, setViewMode } = useLibraryViewMode();

  const filters = useMemo(
    () => ({
      kind: worksKindToServer(kind),
      since: worksDateToSince(date),
      project_id: projectId ? [projectId] : undefined,
    }),
    [kind, date, projectId],
  );

  const {
    data,
    isLoading,
    isError,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPlaceholderData,
  } = useUserWorks(userId, filters);

  // 统计里有产能的成员（在前，带作品数）
  const { data: userStats, isPending: statsPending } = useUsageStats("user");
  const user = data?.pages[0]?.user;
  const statsUsers = useMemo<WorkUser[]>(
    () =>
      (userStats?.rows ?? [])
        .filter((r) => r.user_id)
        .map((r) => ({
          userId: r.user_id as string,
          name: r.label,
          initials: r.badge,
          sublabel: r.sublabel,
          total: r.asset_total,
          search: r.search ?? r.label,
          disabled: r.disabled === true,
        })),
    [userStats],
  );
  // 切换器清单 = 统计行 + 范围内其余成员（作品数 0；团队管理员只有在职，系统管理员含已停用）+ 正在看的成员（推翻 F8 ADR-7，spec §10.4）
  const switcherUsers = useMemo(
    () => mergeWorkUsers(statsUsers, members?.items ?? [], user),
    [statsUsers, members, user],
  );

  const generations = useMemo(
    () => (data?.pages ?? []).flatMap((p) => p.generations),
    [data],
  );

  // 只统计有 output 的 generation（与 Library filtered 同口径）。
  const filteredGenerations = useMemo(
    () => generations.filter((g) => g.output_asset_ids.length > 0),
    [generations],
  );

  // 单件派生：每个 output 一卡。
  const assetEntries = useMemo(
    () =>
      filteredGenerations.flatMap((g) =>
        g.output_asset_ids.map((assetId) => ({
          assetId: String(assetId),
          generation: g,
          assetPreview: g.output_assets?.find((a) => a.asset_id === String(assetId)),
        })),
      ),
    [filteredGenerations],
  );

  // 项目筛选项 = 全部启用项目（/api/v1/projects，team_admin 可访问）。
  const { data: activeProjects } = useActiveProjects();
  const projects = useMemo<WorksProject[]>(
    () => (activeProjects ?? []).map(activeProjectToWorksProject),
    [activeProjects],
  );

  // 历史产出 N（来自 stats 行 asset_total，含删除）；统计还没回来、或这位成员不在统计里时回落到已加载件数。
  // 只查统计行：合并清单里补出来的成员（范围内成员、正在看的成员）作品数是 0，不可信。
  const totalFromStats = useMemo(
    () => statsUsers.find((u) => u.userId === userId)?.total ?? null,
    [statsUsers, userId],
  );

  // sentinel 翻页
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  useInfiniteScroll(
    sentinelRef,
    fetchMore,
    !!hasNextPage && !isFetchingNextPage,
    undefined,
    "1500px",
  );

  const handleSelect = useCallback(
    (next: string) => {
      if (next === userId) return;
      // replace：同页切人不堆 history，「使用统计」返回一步回到统计页
      navigate(`/admin/usage/users/${next}${view === "canvases" ? "?view=canvases" : ""}`, {
        replace: true,
        state: entryState,
      });
    },
    [navigate, userId, view, entryState],
  );
  // 从统计页「查看作品」进来时走浏览器历史返回，恢复统计页 URL 里的维度/口径/排序/搜索；
  // 其余入口（深链直开、只读页「返回作品页」push 进来的）后退会回到别处，一律硬跳统计页。
  const fromUsage = cameFromUsage(entryState);
  const handleBack = useCallback(() => {
    if (fromUsage) navigate(-1);
    else navigate("/admin/usage");
  }, [fromUsage, navigate]);

  const currentSwitchUser = switcherUsers.find((u) => u.userId === userId);
  const displayName = user?.name ?? currentSwitchUser?.name ?? "成员";
  const initials = user?.initials ?? currentSwitchUser?.initials ?? displayName.slice(0, 1);
  const teamLabel =
    user?.primary_team_label && user.secondary_team_label
      ? `${user.primary_team_label} · ${user.secondary_team_label}`
      : user?.primary_team_label ?? user?.secondary_team_label ?? currentSwitchUser?.sublabel ?? null;
  const roleLabel = user ? localizedRole(user.role) : "成员";
  const worksTotal = totalFromStats ?? assetEntries.length;
  const memberDisabled = currentSwitchUser?.disabled === true;
  // 「画布」页签：停用成员的画布只有系统管理员能看（PRD §9）；团队管理员在统计回来、知道停没停用之前不发列表请求
  const canvasesBlocked = !systemAdmin && memberDisabled;
  const canvasesPending = !systemAdmin && statsPending === true;

  return (
    <div className="relative isolate">
      <header className="border-b border-border bg-bg/95 backdrop-blur-md">
        <UserWorksHeader
          displayName={displayName}
          initials={initials}
          roleLabel={roleLabel}
          teamLabel={teamLabel}
          disabled={memberDisabled}
          users={switcherUsers}
          currentUserId={userId}
          onUserSelect={handleSelect}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          worksTotal={worksTotal}
          loadedCount={assetEntries.length}
          onBack={handleBack}
          view={view}
          onViewChange={setView}
          showViewSwitch={canvasAdmin}
          onUserQueryChange={setMemberQuery}
        />

        {view === "works" && (
          <div className="border-t border-border bg-bg">
            <div className="mx-auto max-w-[2160px] px-4 py-3 sm:px-8 xl:px-12">
              <WorksFilterToolbar
                kind={kind}
                onKindChange={setKind}
                date={date}
                onDateChange={setDate}
                projectId={projectId}
                onProjectChange={setProjectId}
                projects={projects}
              />
            </div>
          </div>
        )}
      </header>

      {view === "canvases" && canvasesPending ? (
        <MemberCanvasesPending />
      ) : view === "canvases" && canvasesBlocked ? (
        <DisabledMemberCanvases />
      ) : view === "canvases" ? (
        // 按成员重建：网格的搜索词跟着清空，查询也不借上一位成员的列表当占位（keepPreviousData 只在同一实例内生效）
        <UserCanvasesGrid key={userId} userId={userId} />
      ) : (
        /* 作品 grid */
        <div className="relative mx-auto max-w-[2160px] px-4 py-8 sm:px-8 lg:py-10 xl:px-12">
          {isPlaceholderData && (
            <div role="status" className="pointer-events-none absolute right-4 top-2 flex items-center gap-1.5 text-2xs text-fg-subtle sm:right-8 xl:right-12">
              <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
              正在更新作品
            </div>
          )}
          {isError && isMemberOutOfScope(error) ? (
            // 调组后原团队管理员仍能从统计进来（旧用量），但看不了他现在的作品（PRD §9，与「画布」页签同口径）
            <EmptyState title="这位成员已不在你的管理范围内，看不了他现在的作品" className="py-16" />
          ) : isError && (
            <div className="rounded-md border border-error/40 bg-error/10 px-4 py-3">
              <Tag variant="error">加载失败：{userMessage(error, "请稍后再试")}</Tag>
            </div>
          )}

          {isLoading && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <ForgeShimmer
                  key={i}
                  className="aspect-square rounded-xl"
                  style={{ animationDelay: `${i * 60}ms` }}
                />
              ))}
            </div>
          )}

          {!isLoading && !isError && filteredGenerations.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
              <p className="text-base font-medium text-fg">该成员暂无作品</p>
              <p className="text-sm text-fg-subtle">换个筛选条件，或选择其他成员看看</p>
            </div>
          )}

          {filteredGenerations.length > 0 && (
            <>
              <div
                className={
                  "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 " +
                  (viewMode === "grouped" ? "gap-8 " : "gap-4 ") +
                  (isPlaceholderData ? "pointer-events-none" : "")
                }
                aria-busy={isPlaceholderData || undefined}
              >
                {viewMode === "single"
                  ? assetEntries.map(({ assetId, generation, assetPreview }, i) => (
                      <div key={assetId} data-asset-id={assetId}>
                        <AssetCard
                          assetId={assetId}
                          generationId={generation.id}
                          modelId={generation.model_id}
                          prompt={generation.prompt}
                          createdAt={generation.created_at}
                          kind={generation.kind}
                          params={generation.params}
                          assetPreview={assetPreview}
                          siblingAssetIds={generation.output_asset_ids}
                          inputAssetIds={generation.input_asset_ids}
                          deletable={false}
                          isMine={isMine}
                          eagerFirstScreen={i < FIRST_SCREEN_EAGER}
                        />
                      </div>
                    ))
                  : filteredGenerations.map((generation, i) => {
                      const coverId = String(generation.output_asset_ids[0]);
                      const coverPreview = generation.output_assets?.find(
                        (a) => a.asset_id === coverId,
                      );
                      return (
                        <div key={generation.id} data-asset-id={coverId}>
                          <AssetCard
                            assetId={coverId}
                            generationId={generation.id}
                            modelId={generation.model_id}
                            prompt={generation.prompt}
                            createdAt={generation.created_at}
                            kind={generation.kind}
                            params={generation.params}
                            assetPreview={coverPreview}
                            siblingAssetIds={generation.output_asset_ids}
                            inputAssetIds={generation.input_asset_ids}
                            stackCount={generation.output_asset_ids.length}
                            deletable={false}
                            inlineDeletable={false}
                            isMine={isMine}
                            eagerFirstScreen={i < FIRST_SCREEN_EAGER}
                          />
                        </div>
                      );
                    })}
              </div>

              <div ref={sentinelRef} aria-hidden className="h-1" />
              {isFetchingNextPage && (
                <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <ForgeShimmer
                      key={i}
                      className="aspect-square rounded-xl"
                      style={{ animationDelay: `${i * 60}ms` }}
                    />
                  ))}
                </div>
              )}
              {!hasNextPage && (
                <p className="mt-8 text-center text-2xs text-fg-subtle">
                  到底了 · 共{" "}
                  {viewMode === "single"
                    ? `${assetEntries.length} 件`
                    : `${filteredGenerations.length} 组`}
                </p>
              )}
            </>
          )}
        </div>
      )}

      <BackToTop />
    </div>
  );
}
