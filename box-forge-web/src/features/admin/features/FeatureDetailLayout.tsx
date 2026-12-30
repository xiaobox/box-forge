import { ArrowLeft, LayoutTemplate, PanelsTopLeft, Users, Workflow } from "lucide-react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { Alert, Button, EmptyState, Skeleton, buttonClassName } from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import { useAuthStore } from "../../auth/store";
import { firstAccessibleAdminPath } from "../adminNav";
import { useFeatures } from "../feature-access/useFeatureAccess";

/** 只有画布有本批已交付的内容页；开放范围始终消费目录。 */
export function FeatureDetailLayout({ featureKey: contentKey }: { featureKey?: string }) {
  const { featureKey: routeKey } = useParams();
  const featureKey = contentKey ?? routeKey;
  const features = useFeatures();
  const feature = features.data?.items.find(item => item.key === featureKey);
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const canOpenTemplates = feature?.can_admin_content === true && user?.canvas_admin === true;
  const tab = location.pathname.endsWith("/templates") ? "templates" : "access";
  if (feature && tab === "templates" && !canOpenTemplates) {
    return <Navigate to={firstAccessibleAdminPath(user?.role) ?? "/"} replace />;
  }
  return <div className="flex min-w-0 flex-col gap-6">
    <Link to="/admin/features" className={buttonClassName({ variant: "ghost", size: "sm", className: "self-start -ml-3" })}><ArrowLeft size={14} aria-hidden="true" />返回功能管理</Link>
    {features.error && <Alert role="alert" variant="error">{userMessage(features.error, "功能信息没加载出来")}<Button size="sm" variant="ghost" onClick={() => void features.refetch()}>重试</Button></Alert>}
    {!features.data && features.isPending && <div role="status"><span className="sr-only">正在读取功能信息</span><Skeleton className="h-24 rounded-lg" /></div>}
    {features.data && !feature && <EmptyState title="这个功能不存在" description="返回功能管理查看已注册的功能。" />}
    {feature && <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 text-fg-muted">{feature.key === "canvas" ? <Workflow size={24} /> : <PanelsTopLeft size={24} />}</span>
          <div className="min-w-0"><h2 className="font-display text-2xl font-bold tracking-tight text-fg">{feature.name}</h2><p className="mt-1 text-sm leading-relaxed text-fg-muted">{feature.description}</p></div>
        </div>
        <section aria-label="平台开放状态" className="flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-xs text-fg-muted">
          <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${feature.available ? "bg-success" : "bg-fg-muted"}`} />
          <p>{feature.available ? `已启用 · ${feature.open_to_all ? "全员可用" : "按团队／成员开通"}` : "暂未启用"}</p>
        </section>
      </header>
      <nav aria-label="功能管理页签" className="flex gap-7 border-b border-border">
        {[{ value: "access", label: "开放范围", Icon: Users, disabled: false, title: undefined }, ...(feature.key === "canvas" ? [{ value: "templates", label: "模版", Icon: LayoutTemplate, disabled: !canOpenTemplates, title: canOpenTemplates ? undefined : feature.available ? "当前账号不能管理模版" : "画布暂未开放，无法管理模版" }] : [])].map(({ value, label, Icon, disabled, title }) => <button key={value} type="button" aria-pressed={tab === value} disabled={disabled} title={title}
          onClick={() => void navigate(`/admin/features/${encodeURIComponent(feature.key)}/${value}`)}
          className={`-mb-px inline-flex items-center gap-2 border-b-2 pb-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:cursor-not-allowed disabled:opacity-50 ${tab === value ? "border-ember-500 text-fg" : "border-transparent text-fg-muted hover:text-fg"}`}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </nav>
      {!feature.available && <Alert role="alert" variant="warning">{feature.name}暂未开放。</Alert>}
      <Outlet context={feature} />
    </>}
  </div>;
}
