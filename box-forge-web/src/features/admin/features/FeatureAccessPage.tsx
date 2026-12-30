import { useId, useRef } from "react";
import { Info, UserRound, Users } from "lucide-react";
import { useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { Alert, Button, EmptyState, SearchInput, Skeleton, ToggleGroup } from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import { useDebouncedValue } from "../../canvas/hooks/useDebouncedValue";
import type { FeatureAccessFilters, FeatureCatalogItem } from "../feature-access/types";
import { useFeatureAccessList } from "../feature-access/useFeatureAccess";
import { useAuthStore } from "../../auth/store";
import { FeatureAccessOperationFeedback } from "./FeatureAccessOperationFeedback";
import { FeatureAccessTable } from "./FeatureAccessTable";
import { AdminPagination } from "../shared/AdminPagination";
import { useCursorPagination } from "../shared/useCursorPagination";

export function FeatureAccessPage() {
  const feature = useOutletContext<FeatureCatalogItem>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const subjectType = params.get("subject_type") === "user" ? "user" : "secondary_team";
  const grant = params.get("grant") === "granted" ? "granted" : "all";
  const q = params.get("q") ?? "";
  const search = useDebouncedValue(q.trim(), 250);
  const filters: FeatureAccessFilters = { subject_type: subjectType, grant, q: search, limit: 30 };
  const list = useFeatureAccessList(feature.key, filters);
  const target = subjectType === "user" ? "成员" : "团队";
  const update = (key: string, value: string, defaultValue = "") => {
    const next = new URLSearchParams(params);
    if (value === defaultValue) next.delete(key); else next.set(key, value);
    void navigate({ pathname: location.pathname, search: next.toString(), hash: location.hash }, { replace: true, state: location.state });
  };
  const hasData = list.data !== undefined;
  const teamDescriptionId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const sessionVersion = useAuthStore(state => state.sessionVersion);
  const user = useAuthStore(state => state.user);
  const operationView = JSON.stringify([sessionVersion, user?.id, user?.role, user?.managed_primary_team_id, feature.key, location.pathname, subjectType, grant, q]);
  const pagination = useCursorPagination(list, operationView, q.trim() !== search);
  const rows = pagination.items;
  return <section aria-label="开放范围" className="feature-access-layout flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <ToggleGroup value={subjectType} onValueChange={value => update("subject_type", value, "secondary_team")} ariaLabel="开放目标" size="sm"
          options={[{ value: "secondary_team", label: "团队", Icon: Users }, { value: "user", label: "成员", Icon: UserRound }]} />
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <div className="feature-access-search w-full sm:w-60"><SearchInput ref={searchRef} iconClassName="text-fg-muted" aria-label={`搜索${target}名称`} placeholder={subjectType === "user" ? "搜索姓名或邮箱" : "搜索团队名称"} maxLength={60} value={q} onChange={event => update("q", event.target.value)} /></div>
          <ToggleGroup value={grant} onValueChange={value => update("grant", value, "all")} ariaLabel="开通筛选"
            options={[{ value: "all", label: "全部" }, { value: "granted", label: "已单独开通" }]} />
        </div>
      </div>
    <div className="overflow-hidden rounded-lg border border-border bg-surface-2/20 dark:bg-surface">
      <FeatureAccessOperationFeedback key={operationView} rows={rows} fallbackRef={searchRef}>{operationsPending => <>
      {list.isPending && !list.isError && <div role="status" className="space-y-2 p-4"><span className="sr-only">正在读取开放范围</span>{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-24 rounded-lg" />)}</div>}
      {list.isError && <Alert role="alert" variant="error" className="m-4">{!hasData ? "开放范围没加载出来" : list.isFetchNextPageError ? "更多开放范围没加载出来" : "开放范围没刷新成功"}，{userMessage(list.error, "请检查网络后重试。")}
        <Button variant="ghost" size="sm" disabled={operationsPending} loading={list.isFetching} onClick={() => void (list.isFetchNextPageError ? pagination.retryNext() : list.refetch())}>重试</Button></Alert>}
      {hasData && (rows.length > 0 ? <FeatureAccessTable feature={feature} rows={rows} subjectType={subjectType} teamDescriptionId={teamDescriptionId} /> : <EmptyState title={search || grant === "granted" ? `没有匹配的${target}` : `暂无可见的${target}`} description={search || grant === "granted" ? "换个关键词或筛选条件试试。" : undefined} className="py-12" />)}
      {hasData && <AdminPagination className="border-t border-border px-5 py-3"
        range={<>第 {rows.length ? pagination.index * 30 + 1 : 0}–{rows.length ? pagination.index * 30 + rows.length : 0} 个{target} · 第 {pagination.index + 1} 页</>}
        canPrev={pagination.canPrev} canNext={pagination.canNext} disabled={pagination.disabled || operationsPending}
        onPrev={pagination.previous} onNext={() => void pagination.next()} />}
      </>}</FeatureAccessOperationFeedback>
    </div>
    <div id={teamDescriptionId} className="flex items-start gap-2 text-xs leading-relaxed text-fg-muted">
      <Info size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="space-y-1">
        {subjectType === "secondary_team" && <><p>为本团队成员开通{feature.name}。</p><p>关闭团队权限，不影响已单独开通的成员。</p></>}
        {!feature.available && <p>{feature.name}暂未开放。</p>}
        {feature.open_to_all && <p>已向全员开放。</p>}
        {!feature.can_manage_access && <p>只有系统管理员可以配置开放范围。</p>}
        {subjectType === "user" && <p>成员展示当前使用状态。团队已开通的成员无需重复开通个人权限。</p>}
      </div>
    </div>
  </section>;
}
