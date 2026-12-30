import { useContext, useEffect, useId, useRef, useState } from "react";
import { Users } from "lucide-react";
import { Alert, Button, Switch, TableCell, TableRow } from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import { FeatureAccessSources } from "./FeatureAccessSources";
import { useAuthStore } from "../../auth/store";
import { UserFeatureAccessActions } from "./UserFeatureAccessActions";
import { useSetFeatureAccess } from "./useFeatureAccess";
import { FeatureAccessOperationContext } from "../features/FeatureAccessOperationContext";
import { MemberAvatar } from "../shared/MemberAvatar";
import type { FeatureAccessRow as AccessRow, FeatureCatalogItem } from "./types";

export interface FeatureAccessRowProps { feature: FeatureCatalogItem; row: AccessRow; showSubject?: boolean; mode?: "status" | "manage"; presentation?: "panel" | "table"; tableHeaderIds?: string[]; teamDescriptionId?: string }
export function FeatureAccessRow({ feature, row, showSubject = false, mode = "status", presentation = "panel", tableHeaderIds, teamDescriptionId }: FeatureAccessRowProps) {
  const mutation = useSetFeatureAccess();
  const operations = useContext(FeatureAccessOperationContext);
  const persistentFeedback = presentation === "table" && !!operations;
  const trackedOperation = persistentFeedback ? operations.get(row) : undefined;
  const descriptionId = useId();
  const statusRef = useRef<HTMLSpanElement>(null);
  const managing = mode === "manage";
  const sessionVersion = useAuthStore(state => state.sessionVersion);
  const identity = `${row.subject_type}-${row.subject.id}-${feature.key}-${sessionVersion}`;
  const name = row.subject_type === "user" ? row.subject.display_name : row.subject.name;
  const matches = mutation.variables?.subjectType === row.subject_type && mutation.variables?.subjectId === row.subject.id && mutation.variables?.featureKey === feature.key;
  const pending = managing && matches && mutation.isPending;
  const response = mutation.data?.row;
  const saved = persistentFeedback ? trackedOperation?.result?.row : matches ? response : undefined;
  const [expiredResponse, setExpiredResponse] = useState<AccessRow>();
  useEffect(() => {
    if (!response) return;
    const timer = window.setTimeout(() => setExpiredResponse(response), 4000);
    return () => window.clearTimeout(timer);
  }, [response]);
  // 服务端确认结果先显示；后续重读以最新行 prop 为准，由共用缓存保持一致。
  const error = matches && mutation.error;
  const refreshError = persistentFeedback ? trackedOperation?.result?.refreshError : matches && mutation.data?.refreshError;
  const directly = row.access.granted_directly;
  const canEdit = feature.can_manage_access;
  const label = `为${name}额外开通${feature.name}`;
  const userStatus = row.subject_type === "user" ? row.access.can_use ? "已开通" :
    row.access.blocked_reason === "account_disabled" || row.access.blocked_reason === "feature_unavailable" ? "暂不可用" : "未开通" : null;
  const blockedReason = row.subject_type === "user" && !row.access.can_use ?
    row.access.blocked_reason === "account_disabled" ? "账号已停用，当前不能使用" :
    row.access.blocked_reason === "feature_unavailable" ? "功能暂未开放，当前不能使用" : null : null;
  const otherSource = saved?.subject_type === "user" ? saved.access.sources.find(source => source.code === "secondary_team" || source.code === "managed_primary_team") : undefined;
  const success = saved?.access.granted_directly ? "已开通个人授权。" : saved?.subject_type === "user" && saved.access.can_use ?
    `已撤销个人授权，仍可通过${otherSource?.subject_name ?? "其他来源"}使用。` : "已撤销个人授权。";
  const showSaved = managing && !pending && saved && (persistentFeedback ? !trackedOperation?.expired : saved !== expiredResponse) && saved.access.granted_directly === directly;
  const revokeNeedsConfirmation = presentation === "table" && row.subject_type === "user" && mutation.variables?.enabled === false;
  const saveTableAccess = async (enabled: boolean) => {
    const operation = operations?.start(row, enabled);
    try {
      const result = await mutation.mutateAsync({ featureKey: feature.key, subjectType: row.subject_type, subjectId: row.subject.id, enabled });
      operation?.complete(result);
      return result;
    } catch (error) { operation?.fail(error); throw error; }
  };
  const feedback = <>
    {showSaved && (row.subject_type === "user" || presentation === "table") && <p role="status" className="mt-2 text-xs leading-relaxed text-fg-muted">{row.subject_type === "secondary_team" ? "团队开通设置已保存。" : success}</p>}
    {pending && <p role="status" className="mt-2 text-xs text-fg-muted">保存中…</p>}
    {managing && error && <Alert role="alert" variant="error" className="mt-3">{userMessage(error, "设置未保存，请重试")}
      {!revokeNeedsConfirmation && <Button variant="ghost" size="sm" onClick={() => {
        if (presentation === "table") void saveTableAccess(mutation.variables!.enabled).catch(() => undefined);
        else mutation.mutate(mutation.variables!);
      }}>重试保存</Button>}</Alert>}
    {managing && Boolean(refreshError) && <Alert role="alert" variant="warning" className="mt-3">设置已保存，当前账号状态刷新失败，请重试。
      <Button variant="ghost" size="sm" disabled={persistentFeedback ? trackedOperation?.refreshing : mutation.isRefreshing} onClick={() => void (persistentFeedback ? operations.retryRefresh(row) : mutation.retryRefresh())}>{(persistentFeedback ? trackedOperation?.refreshing : mutation.isRefreshing) ? "刷新中…" : "重试刷新"}</Button></Alert>}
  </>;
  if (presentation === "table") {
    const isUser = row.subject_type === "user";
    const hasFeedback = pending || Boolean(error) || Boolean(refreshError) || showSaved;
    return <>
      <TableRow aria-busy={pending} className="feature-access-record">
        <TableCell headers={tableHeaderIds?.[0]}>
          <div className="flex min-w-0 items-center gap-3">
            {isUser ? <MemberAvatar key={row.subject.avatar_url ?? "no-avatar"} name={name} avatarUrl={row.subject.avatar_url} /> :
              <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-fg-muted"><Users size={18} /></span>}
            <div className="min-w-0"><p className="break-words text-sm font-medium text-fg">{name}</p>
              {isUser && row.subject.email && <p className="mt-0.5 break-all text-xs text-fg-muted">{row.subject.email}</p>}
            </div>
          </div>
        </TableCell>
        <TableCell headers={tableHeaderIds?.[1]} className="break-words text-sm text-fg-muted">
          {isUser ? [row.subject.primary_team_name, row.subject.secondary_team_name].filter(Boolean).join(" / ") || "未分配团队" : row.subject.primary_team_name}
        </TableCell>
        {isUser ? <>
          <TableCell headers={tableHeaderIds?.[2]}>
            <p className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-fg ${row.access.can_use ? "bg-success/10" : "bg-surface-2"}`}><span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.access.can_use ? "bg-success" : "bg-fg-subtle"}`} /><span ref={statusRef} tabIndex={managing ? -1 : undefined}>{userStatus}</span></p>
            {row.access.sources.length > 0 && <div className="mt-1"><FeatureAccessSources sources={row.access.sources} /></div>}
            {blockedReason && <p className="mt-1 text-xs leading-relaxed text-fg-muted">{blockedReason}</p>}
          </TableCell>
          <TableCell headers={tableHeaderIds?.[3]}>
            {managing && <UserFeatureAccessActions key={identity} feature={feature} row={row} pending={pending} statusRef={statusRef} presentation="table"
              onChange={saveTableAccess} />}
          </TableCell>
        </> : <TableCell headers={tableHeaderIds?.[2]}>
          <div className="flex items-center gap-3">
            {managing && canEdit && <span className="feature-access-team-setting text-xs text-fg-muted">{directly ? "已开通" : "未开通"}</span>}
            {managing && canEdit ? <Switch label={label} checked={directly} disabled={pending || !row.access.can_edit} aria-describedby={teamDescriptionId}
              onCheckedChange={enabled => { void saveTableAccess(enabled).catch(() => undefined); }} /> : <span className="text-xs font-medium text-fg-muted">{directly ? "已开通" : "未开通"}</span>}
          </div>
        </TableCell>}
      </TableRow>
      {hasFeedback && <TableRow className="feature-access-feedback"><TableCell colSpan={isUser ? 4 : 3}>{feedback}</TableCell></TableRow>}
    </>;
  }
  return <div className="min-w-0 border-b border-border px-4 py-4 last:border-b-0" aria-busy={pending}>
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium text-fg">{showSubject ? name : feature.name}</p>
        {showSubject && <p className="mt-0.5 break-words text-xs text-fg-muted">{row.subject_type === "user" ? [row.subject.primary_team_name, row.subject.secondary_team_name].filter(Boolean).join(" / ") || "未分配团队" : row.subject.primary_team_name}</p>}
        {showSubject && row.subject_type === "user" && row.subject.email && <p className="mt-0.5 break-all text-xs text-fg-muted">{row.subject.email}</p>}
        {!showSubject && feature.description && <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{feature.description}</p>}
        {userStatus && <p className={`mt-2 text-xs font-medium ${row.subject_type === "user" && row.access.can_use ? "text-success" : "text-fg-muted"}`}><span ref={statusRef} tabIndex={managing ? -1 : undefined}>{userStatus}</span>{row.subject_type === "user" && row.access.sources.length > 0 && <> · <FeatureAccessSources sources={row.access.sources} /></>}</p>}
      </div>
      {row.subject_type === "secondary_team" && <div className="flex shrink-0 flex-col items-end gap-2">
        <span className="text-2xs text-fg-muted">团队开通</span>
        {managing && canEdit ? <Switch label={label} checked={directly} disabled={pending || !row.access.can_edit} aria-describedby={descriptionId}
          onCheckedChange={enabled => mutation.mutate({ featureKey: feature.key, subjectType: row.subject_type, subjectId: row.subject.id, enabled })} /> :
          <span className="text-xs font-medium text-fg-muted">{directly ? "已开通" : "未开通"}</span>}
      </div>}
    </div>
    {((managing && row.subject_type === "secondary_team") || blockedReason || (managing && !canEdit)) && <div id={descriptionId} className="mt-2 space-y-2 text-xs leading-relaxed text-fg-muted">
      {row.subject_type === "user" ? <>
        {blockedReason && <p>{blockedReason}</p>}
      </> : <>
        <p>为本团队成员开通{feature.name}。</p>
        <p>关闭团队权限，不影响已单独开通的成员。</p>
      </>}
      {managing && row.subject_type === "secondary_team" && !row.access.available && <p>{feature.name}暂未开放。</p>}
      {managing && row.subject_type === "secondary_team" && row.access.open_to_all && <p>已向全员开放。</p>}
      {managing && !canEdit && <p>只有系统管理员可以配置开放范围。</p>}
    </div>}
    {managing && row.subject_type === "user" && <UserFeatureAccessActions key={identity} feature={feature} row={row} pending={pending}
      statusRef={statusRef}
      onChange={enabled => mutation.mutate({ featureKey: feature.key, subjectType: "user", subjectId: row.subject.id, enabled })} />}
    {feedback}
  </div>;
}
