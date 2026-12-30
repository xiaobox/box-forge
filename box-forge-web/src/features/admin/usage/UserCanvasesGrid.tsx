import { Workflow } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, EmptyState, SearchInput, Skeleton } from "../../../shared/components/forge";
import { ADMIN_CANVAS_FROM_WORKS, adminCanvasPath } from "../../../shared/generations/routes";
import { userMessage } from "../../../lib/userMessage";
import { useDebouncedValue } from "../../canvas/hooks/useDebouncedValue";
import { CanvasCard } from "../../canvas/home/CanvasCard";
import { isMemberOutOfScope } from "./api";
import { useUserCanvases } from "./hooks/useUserCanvases";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(theme(spacing.60),1fr))] gap-4";
const SHELL = "mx-auto max-w-[2160px] px-4 py-8 sm:px-8 lg:py-10 xl:px-12";

function CanvasesSkeleton() {
  return (
    <div className={GRID} aria-busy="true">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="aspect-[16/10] rounded-lg" />
      ))}
    </div>
  );
}

/** 看不了这位成员的画布：照实说原因，不给「重试」（重试也一样）。 */
function CanvasesUnavailable({ title }: { title: string }) {
  return <EmptyState icon={<Workflow size={24} strokeWidth={1.75} />} title={title} className="py-16" />;
}

/**
 * 团队管理员看已停用成员的「画布」页签（统计里有生成记录的停用成员照常列出）：停用成员的资源只由系统管理员承接（PRD §9），
 * 列表接口会 404，所以不发请求，直接说明。系统管理员看停用成员照常走 UserCanvasesGrid。
 */
export function DisabledMemberCanvases() {
  return (
    <div className={SHELL}>
      <CanvasesUnavailable title="这位成员已停用，看不了他的画布" />
    </div>
  );
}

/** 团队管理员：统计还没回来、还不知道这位成员停没停用时先占位，不发列表请求（停用了会 404）。 */
export function MemberCanvasesPending() {
  return (
    <div className={SHELL}>
      <CanvasesSkeleton />
    </div>
  );
}

/** 用户作品页「画布」页签（spec §10.4）：该成员未删除的画布，点开进只读页；名称搜索、分页加载。 */
export function UserCanvasesGrid({ userId }: { userId: string }) {
  const [q, setQ] = useState("");
  const search = useDebouncedValue(q.trim(), 250);
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useUserCanvases(userId, search);
  const items = useMemo(() => (data?.pages ?? []).flatMap((page) => page.items), [data]);
  // 已经有卡片时，「加载更多」或后台重拉没成功不收起网格：只在底部说明并给「重试」（同管理中心模版表）
  const hasRows = data !== undefined;
  return (
    <div className={SHELL}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-fg-muted">点开只读查看：可以看流程、节点设置与结果，不能编辑、运行或下载。</p>
        {/* SearchInput 外层自带 w-full、className 落在里面的 input 上：宽度由外面这层定（同 TemplateBrowser） */}
        <div className="w-full sm:w-56">
          <SearchInput
            aria-label="搜索画布名称"
            placeholder="搜索画布名称"
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
        </div>
      </div>
      <div className="mt-6">
        {isError && isMemberOutOfScope(error) ? (
          // 调组后原团队管理员仍能从统计进作品页（旧用量），但不能看他现在的画布（PRD §9，审计 B-L6）
          <CanvasesUnavailable title="这位成员已不在你的管理范围内，看不了他现在的画布" />
        ) : isError && !hasRows ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm font-medium text-fg">画布列表没加载出来</p>
            <p className="text-xs text-fg-subtle">{userMessage(error, "请检查网络后重试。")}</p>
            <Button variant="anvil" onClick={() => void refetch()}>
              重试
            </Button>
          </div>
        ) : isLoading ? (
          <CanvasesSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Workflow size={24} strokeWidth={1.75} />}
            title={search ? "没有匹配的画布" : "该成员还没有画布"}
            description={search ? "换个关键词试试。" : undefined}
            className="py-16"
          />
        ) : (
          <>
            <ul className={GRID}>
              {items.map((item) => (
                <li key={item.id}>
                  <CanvasCard item={item} to={adminCanvasPath(item.id)} showPin={false} state={ADMIN_CANVAS_FROM_WORKS} />
                </li>
              ))}
            </ul>
            {!isError && hasNextPage && (
              <div className="mt-6 flex justify-center">
                <Button variant="ghost" loading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
                  加载更多
                </Button>
              </div>
            )}
          </>
        )}
        {isError && hasRows && !isMemberOutOfScope(error) && (
          <div role="alert" className="mt-6 flex flex-wrap items-center justify-center gap-3 text-center">
            <p className="text-xs text-fg-subtle">
              {isFetchNextPageError ? "更多画布没加载出来" : "画布列表没刷新成功"}，{userMessage(error, "请检查网络后重试。")}
            </p>
            <Button
              variant="anvil"
              size="sm"
              loading={isFetching}
              onClick={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
            >
              重试
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
