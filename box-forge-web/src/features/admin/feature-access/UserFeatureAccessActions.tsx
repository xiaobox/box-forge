import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Minus, Plus } from "lucide-react";
import { Button, ConfirmDialog } from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import type { FeatureCatalogItem, FeatureUserAccessRow } from "./types";

export function UserFeatureAccessActions({ feature, row, pending, statusRef, onChange, presentation = "panel" }: {
  feature: FeatureCatalogItem;
  row: FeatureUserAccessRow;
  pending: boolean;
  statusRef: RefObject<HTMLSpanElement | null>;
  onChange: (enabled: boolean) => void | Promise<unknown>;
  presentation?: "panel" | "table";
}) {
  const effectId = useId();
  const primaryAction = useRef<HTMLButtonElement>(null);
  const submittedFrom = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string>();
  const mounted = useRef(true);
  const openingAction = useRef<HTMLButtonElement | null>(null);
  const confirmedClose = useRef(false);
  const table = presentation === "table";
  const busy = pending || confirming;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const directly = row.access.granted_directly;
  const inherited = row.access.sources.some(source => source.code !== "direct_user");
  const canGrant = !directly && !row.access.can_use && !row.access.sources.length && row.access.blocked_reason === "not_granted";
  const canEdit = feature.can_manage_access && row.access.can_edit;
  // 同一会话内权限也会变；使旧预览失效，恢复权限后不能自动重新弹出。
  if (open && (!canEdit || (!directly && !busy))) setOpen(false);
  useEffect(() => {
    const cancelFocusRecovery = () => { submittedFrom.current = null; };
    document.addEventListener("keydown", cancelFocusRecovery, true);
    document.addEventListener("pointerdown", cancelFocusRecovery, true);
    return () => {
      document.removeEventListener("keydown", cancelFocusRecovery, true);
      document.removeEventListener("pointerdown", cancelFocusRecovery, true);
    };
  }, []);
  useLayoutEffect(() => {
    if (pending || (table && (open || confirmedClose.current)) || !submittedFrom.current) return;
    (primaryAction.current ?? statusRef.current)?.focus();
    submittedFrom.current = null;
  }, [pending, directly, canGrant, statusRef, table, open]);
  const name = row.subject.display_name;
  const submit = (enabled: boolean, button: HTMLButtonElement) => {
    submittedFrom.current = document.activeElement === button ? button : null;
    const result = onChange(enabled);
    // 表格使用 mutateAsync；普通开通失败由行反馈负责，避免未处理的拒绝。
    if (result) void result.catch(() => undefined);
  };
  const effect = inherited ? row.access.can_use ? "仍可通过其他来源使用。" : "其他授权来源会保留。" : "当前没有其他授权来源，撤销后的使用状态以保存结果为准。";
  const inheritedSources = row.access.sources.filter(source => source.code !== "direct_user");
  const inheritedNames = inheritedSources.map(source => source.subject_name ?? (source.code === "open_to_all" ? "全员开放" : source.code === "system_admin" ? "系统管理员" : "其他来源")).join("、");
  const tableEffect = inherited && row.access.can_use ? `仍可通过${inheritedNames}使用${feature.name}。` : effect;
  const confirm = async () => {
    if (busy || !canEdit || !directly) return;
    submittedFrom.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    setConfirming(true); setConfirmError(undefined);
    try {
      await onChange(false);
      if (!mounted.current) return;
      confirmedClose.current = true;
      setOpen(false);
    } catch (error) {
      if (mounted.current) setConfirmError(userMessage(error, "设置未保存，请重试"));
    } finally {
      if (mounted.current) setConfirming(false);
    }
  };
  if ((!canEdit || (!directly && !canGrant)) && !open) return table ? <span className="text-xs text-fg-subtle">—</span> : null;
  return <div className={table ? "feature-access-actions" : "mt-3 space-y-2"}>
    <div className={`flex flex-wrap gap-2 ${table ? "justify-start" : "justify-end"}`}>
      {canEdit && (directly || canGrant) && (directly ? <Button ref={primaryAction} type="button" size="sm" variant={table ? "anvil" : "ghost"} disabled={busy}
        className={table ? "w-28 justify-center" : undefined} iconLeft={table ? <Minus size={14} aria-hidden="true" /> : undefined}
        aria-label={`撤销${name}的${feature.name}个人授权`} aria-describedby={effectId}
        onClick={event => {
          if (!table) { submit(false, event.currentTarget); return; }
          openingAction.current = event.currentTarget; confirmedClose.current = false;
          setConfirmError(undefined); setOpen(true);
        }}>{table ? "撤销授权" : "撤销个人授权"}</Button> :
        <Button ref={primaryAction} type="button" size="sm" variant="anvil" disabled={busy}
          className={table ? "w-28 justify-center" : undefined} iconLeft={table ? <Plus size={14} aria-hidden="true" /> : undefined}
          aria-label={`为${name}开通${feature.name}权限`} onClick={event => submit(true, event.currentTarget)}>开通权限</Button>)}
    </div>
    {directly && <p id={effectId} className={table ? "sr-only" : "text-xs leading-relaxed text-fg-muted"}>撤销只移除个人授权，{effect}</p>}
    {table && <ConfirmDialog open={open && canEdit} onOpenChange={next => { if (!busy) setOpen(next); }} tone="warning" title={<span className="break-words">撤销{name}的个人授权？</span>}
      description={<span className="break-words">只移除个人授权，{tableEffect}</span>} confirmLabel="撤销个人授权" pendingLabel="保存中…" isPending={busy} errorMessage={confirmError}
      onConfirm={() => void confirm()} onCloseAutoFocus={event => {
        event.preventDefault();
        if (confirmedClose.current) {
          if (submittedFrom.current) (primaryAction.current ?? statusRef.current)?.focus();
        } else (openingAction.current?.isConnected ? openingAction.current : primaryAction.current ?? statusRef.current)?.focus();
        submittedFrom.current = null;
        confirmedClose.current = false;
      }} />}
  </div>;
}
