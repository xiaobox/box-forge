import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Download } from "lucide-react";
import { useAuthStore } from "../../auth/store";
import { useUsageFilters } from "./hooks/useUsageFilters";
import { useUsageStats } from "./hooks/useUsageStats";
import { sortUsageRows } from "./sortUsageRows";
import type { UsageDimension } from "./types";
import { UsageSummaryCards } from "./components/UsageSummaryCards";
import { UsageDimensionSwitch } from "./components/UsageDimensionSwitch";
import { UsageMetricSwitch } from "./components/UsageMetricSwitch";
import { UsageTable } from "./components/UsageTable";
import { UserSearchInput } from "./components/UserSearchInput";
import { Button, Skeleton } from "../../../shared/components/forge";
import { ADMIN_WORKS_FROM_USAGE } from "../../../shared/generations/routes";
import { downloadUsageReport } from "./exportUsageReport";

/** 各维度的口径说明（spec §5.1 #4）。 */
const CALIBER: Record<UsageDimension, { name: string; note: string }> = {
  project: { name: "按项目", note: "按当前归属项目统计（更正即生效）" },
  team: { name: "按团队", note: "按生成时所属团队统计（快照，转组不改写历史）" },
  user: { name: "按个人", note: "按作品的生成者统计" },
};

export function AdminUsagePage() {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.user?.role);
  // 筛选状态以 URL 为真源（?dim=&metric=&sort=&q=）——跳去用户作品页再返回时恢复。
  const { dimension, metric, search, sort, setDimension, setMetric, setSearch, toggleSort } =
    useUsageFilters();

  const { data, isLoading } = useUsageStats(dimension);

  const subtitle =
    role === "system_admin" ? "全平台 · 所有团队的产能总览" : "你管理的团队 · 团队范围内的产能";

  const isUser = dimension === "user";
  const rows = data?.rows ?? [];
  const filteredRows = useMemo(() => {
    if (!isUser || !search.trim()) return rows;
    const q = search.trim().toLowerCase();
    return rows.filter((r) => (r.search ?? r.label).toLowerCase().includes(q));
  }, [rows, isUser, search]);
  const sortedRows = useMemo(
    () => sortUsageRows(filteredRows, metric, sort),
    [filteredRows, metric, sort],
  );

  const caliber = CALIBER[dimension];
  const canExport = Boolean(data) && data?.dimension === dimension;

  function handleExportReport() {
    if (!data || data.dimension !== dimension) return;
    downloadUsageReport({
      stats: data,
      dimension,
      rows: sortedRows,
      scopeLabel: subtitle,
      search: isUser ? search : undefined,
      exportedAt: new Date(),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-xl font-bold tracking-tight text-fg">
            使用统计
          </h2>
          <p className="text-sm text-fg-muted">{subtitle}</p>
        </div>
        <Button
          type="button"
          variant="forge"
          size="sm"
          iconLeft={<Download size={14} strokeWidth={2} />}
          disabled={!canExport}
          onClick={handleExportReport}
          className="w-fit"
        >
          导出报表
        </Button>
      </header>

      <UsageSummaryCards
        summary={data?.summary}
        assetSummary={data?.asset_summary}
        metric={metric}
        isLoading={isLoading}
      />

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <UsageDimensionSwitch
              dimension={dimension}
              onChange={(d: UsageDimension) => setDimension(d)}
            />
            {isUser && (
              <UserSearchInput value={search} onChange={setSearch} />
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-fg-subtle">口径</span>
            <UsageMetricSwitch metric={metric} onChange={setMetric} />
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-fg-subtle">
          <span className="font-medium text-fg-muted">{caliber.name}</span>
          <span aria-hidden>·</span>
          <span>{caliber.note}</span>
          <span aria-hidden>·</span>
          <span>
            {metric === "asset" ? "当前显示作品数（含已删除）" : "当前显示任务数（含失败 / 删除记录）"}
          </span>
        </div>

        {isLoading ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton
                key={i}
                data-testid="usage-table-shimmer"
                className="h-14 rounded-lg"
              />
            ))}
          </div>
        ) : (
          <UsageTable
            dimension={dimension}
            metric={metric}
            rows={sortedRows}
            sort={sort}
            onToggleSort={toggleSort}
            onViewWorks={(userId) => navigate(`/admin/usage/users/${userId}`, { state: ADMIN_WORKS_FROM_USAGE })}
          />
        )}
      </div>
    </div>
  );
}
