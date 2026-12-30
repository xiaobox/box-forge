import { ArrowRight, Workflow } from "lucide-react";
import { Link } from "react-router-dom";
import { Alert, Button, EmptyState, Skeleton, buttonClassName } from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import { useFeatures } from "../feature-access/useFeatureAccess";

export function FeatureManagementPage() {
  const features = useFeatures();
  return <div className="flex min-w-0 flex-col gap-6">
    <header className="space-y-1">
      <h2 className="font-display text-xl font-bold tracking-tight text-fg">功能管理</h2>
      <p className="text-sm text-fg-muted">查看功能开放状态，管理团队与成员的使用范围。</p>
    </header>
    {features.error && <Alert role="alert" variant="error">{userMessage(features.error, "功能列表没加载出来")}
      <Button variant="ghost" size="sm" onClick={() => void features.refetch()}>重试</Button></Alert>}
    {!features.data && features.isPending && <div role="status"><span className="sr-only">正在读取功能列表</span><Skeleton className="h-28 rounded-xl" /></div>}
    {features.data && (features.data.items.length === 0 ? <EmptyState title="暂无可管理的功能" className="rounded-xl border border-border py-12" /> :
      <div className="space-y-3">{features.data.items.map(feature => <article key={feature.key} className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-surface-2/40 px-5 py-5 transition-colors duration-instant hover:border-border-strong dark:bg-surface">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-3/60 text-fg-muted"><Workflow size={21} strokeWidth={1.75} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1 basis-48"><h3 className="font-display text-base font-semibold text-fg">{feature.name}</h3><p className="mt-1 text-sm leading-relaxed text-fg-muted">{feature.description}</p></div>
        <p className="text-xs text-fg-muted">{feature.available ? feature.open_to_all ? "已向全员开放" : "按范围开放" : "暂未开放"}</p>
        <Link to={`/admin/features/${encodeURIComponent(feature.key)}/access`} aria-label={`管理${feature.name}`} className={buttonClassName({ size: "sm" })}>管理<ArrowRight size={14} aria-hidden="true" /></Link>
      </article>)}</div>)}
  </div>;
}
