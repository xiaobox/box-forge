import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Alert, Button } from "../../../shared/components/forge";
import { captureAuthIdentity, isCurrentAuthIdentity } from "../../auth/store";
import type { AuthRequestIdentity } from "../../auth/store";
import { FeatureAccessOperationContext } from "./FeatureAccessOperationContext";
import type { FeatureAccessOperationResult, StartFeatureAccessOperation } from "./FeatureAccessOperationContext";
import type { FeatureAccessRow } from "../feature-access/types";

interface Operation {
  id: number;
  row: FeatureAccessRow;
  enabled: boolean;
  identity: AuthRequestIdentity;
  result?: FeatureAccessOperationResult;
  expired?: boolean;
  refreshing?: boolean;
}

/** 操作结果跨分页保留：可见行从 context 读回，目标不在当前页时由这里接管。 */
export function FeatureAccessOperationFeedback({ rows, fallbackRef, children }: {
  rows: FeatureAccessRow[];
  fallbackRef: RefObject<HTMLInputElement | null>;
  children: ReactNode | ((pending: boolean) => ReactNode);
}) {
  const [operations, setOperations] = useState<Operation[]>([]);
  const mounted = useRef(true);
  const nextId = useRef(0);
  const active = useRef(new Map<number, { origin: HTMLElement | null; recover: boolean }>());
  const timers = useRef(new Set<number>());
  useEffect(() => {
    mounted.current = true;
    const liveTimers = timers.current;
    const cancelRecovery = () => { active.current.forEach(focus => { focus.recover = false; }); };
    document.addEventListener("keydown", cancelRecovery, true);
    document.addEventListener("pointerdown", cancelRecovery, true);
    return () => {
      mounted.current = false;
      liveTimers.forEach(timer => window.clearTimeout(timer));
      document.removeEventListener("keydown", cancelRecovery, true);
      document.removeEventListener("pointerdown", cancelRecovery, true);
    };
  }, []);
  const missing = (operation: Operation) => !rows.some(row => row.subject_type === operation.row.subject_type && row.subject.id === operation.row.subject.id);
  useLayoutEffect(() => {
    for (const operation of operations) {
      const focus = active.current.get(operation.id);
      if (!rows.some(row => row.subject_type === operation.row.subject_type && row.subject.id === operation.row.subject.id) && focus?.recover && !focus.origin?.isConnected) {
        const current = document.activeElement;
        if (current === document.body || current === document.documentElement) fallbackRef.current?.focus();
        focus.recover = false;
      }
    }
  }, [operations, rows, fallbackRef]);
  const start: StartFeatureAccessOperation = (row, enabled) => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const operation: Operation = { id: nextId.current++, row, enabled, identity: captureAuthIdentity() };
    active.current.set(operation.id, { origin, recover: origin?.tagName === "BUTTON" });
    setOperations(previous => [...previous.filter(item => item.row.subject_type !== row.subject_type || item.row.subject.id !== row.subject.id), operation]);
    const current = () => mounted.current && isCurrentAuthIdentity(operation.identity);
    const update = (change: Partial<Operation>) => { if (current()) setOperations(previous => previous.map(item => item.id === operation.id ? { ...item, ...change } : item)); };
    return {
      complete: result => {
        if (!current()) return;
        update({ result });
        const timer = window.setTimeout(() => {
          timers.current.delete(timer); active.current.delete(operation.id);
          if (current()) setOperations(previous => previous.flatMap(item => item.id !== operation.id ? [item] : item.result?.refreshError ? [{ ...item, expired: true }] : []));
        }, 4000);
        timers.current.add(timer);
      },
      fail: () => { active.current.delete(operation.id); if (current()) setOperations(previous => previous.filter(item => item.id !== operation.id)); },
    };
  };
  const retryRefresh = async (operation: Operation) => {
    if (!operation.result || operation.refreshing || !isCurrentAuthIdentity(operation.identity)) return;
    const update = (change: Partial<Operation>) => { if (mounted.current && isCurrentAuthIdentity(operation.identity)) setOperations(previous => previous.map(item => item.id === operation.id ? { ...item, ...change } : item)); };
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focus = { origin, recover: origin?.tagName === "BUTTON" };
    active.current.set(operation.id, focus);
    update({ refreshing: true });
    try {
      await operation.result.refresh();
      if (mounted.current && isCurrentAuthIdentity(operation.identity)) {
        if (focus.recover && (document.activeElement === origin || (!origin?.isConnected && document.activeElement === document.body))) fallbackRef.current?.focus();
        setOperations(previous => previous.flatMap(item => item.id !== operation.id ? [item] : item.expired ? [] : [{ ...item, refreshing: false, result: { ...operation.result!, refreshError: null } }]));
      }
    } catch (error) { update({ refreshing: false, result: { ...operation.result, refreshError: error } }); }
    finally { active.current.delete(operation.id); }
  };
  const get = (row: FeatureAccessRow) => operations.find(operation => operation.row.subject_type === row.subject_type && operation.row.subject.id === row.subject.id);
  const context = { start, get, retryRefresh: async (row: FeatureAccessRow) => {
    const operation = get(row);
    if (operation) await retryRefresh(operation);
  } };
  return <FeatureAccessOperationContext.Provider value={context}>{typeof children === "function" ? children(operations.some(operation => !operation.result)) : children}{operations.filter(missing).map(operation => {
    const result = operation.result;
    const name = operation.row.subject_type === "user" ? operation.row.subject.display_name : operation.row.subject.name;
    return <div key={operation.id} className="min-w-0 break-words space-y-2 border-t border-border px-5 py-3 text-xs leading-relaxed text-fg-muted">
      <p className="font-medium text-fg">{name}</p>
      {!result && <p role="status">正在更新开放范围…</p>}
      {result && !operation.expired && <p role="status">{result.row.subject_type === "secondary_team" ? "团队开通设置已保存。" : operation.enabled ? `已为${name}开通个人授权。` : `已撤销${name}的个人授权。${result.row.access.can_use ? "仍可通过其他来源使用。" : ""}`}</p>}
      {Boolean(result?.refreshError) && <Alert role="alert" variant="warning">设置已保存，当前账号状态刷新失败，请重试。
        <Button variant="ghost" size="sm" disabled={operation.refreshing} onClick={() => void retryRefresh(operation)}>{operation.refreshing ? "刷新中…" : "重试刷新"}</Button>
      </Alert>}
    </div>;
  })}</FeatureAccessOperationContext.Provider>;
}
