import { ArrowLeft, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button, EmptyState } from "../../../shared/components/forge";
import { adminUserCanvasesPath, cameFromWorks } from "../../../shared/generations/routes";
import { userMessage } from "../../../lib/userMessage";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";
import { CanvasDocProvider } from "../store/CanvasDocProvider";
import type { CanvasDoc } from "../types";
import { CanvasEditor } from "./CanvasEditor";
import { EditorLoading } from "./CanvasEditorPage";
import { ReadonlyBanner } from "./ReadonlyBanner";
import { useCanvasPage } from "./useCanvasPage";

/**
 * 只读页头：固定的只读说明 + 「返回 XX 的作品页」+ 画布名（没有保存状态、撤销、运行、保存为模版）。
 * 「返回」：从作品页「画布」页签点进来的走后退（回到原来那一页，作品页「使用统计」的后退才不会退回这里）；
 * 其余入口（作品详情、收藏页、旧链接直达）固定去归属人作品页的画布页签（D46）。
 */
function AdminCanvasHeader({ doc }: { doc: CanvasDoc }) {
  const navigate = useNavigate();
  const fromWorks = cameFromWorks(useLocation().state);
  return (
    <>
      <ReadonlyBanner owner={doc.owner.name} />
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-3">
        <Button
          variant="ghost"
          size="sm"
          iconLeft={<ArrowLeft size={14} strokeWidth={2} />}
          onClick={() => (fromWorks ? navigate(-1) : navigate(adminUserCanvasesPath(doc.owner.id)))}
        >
          {`返回 ${doc.owner.name} 的作品页`}
        </Button>
        <span aria-hidden className="h-5 w-px shrink-0 bg-border" />
        <h1 className="min-w-0 truncate text-sm font-medium text-fg" title={doc.title}>
          {doc.title}
        </h1>
        {doc.project_name && <span className="shrink-0 truncate text-xs text-fg-subtle">{doc.project_name}</span>}
      </div>
    </>
  );
}

/** 打不开（已删 / 已不在查看范围内）或没加载出来。 */
function AdminCanvasUnavailable({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const navigate = useNavigate();
  const unavailable = error === undefined || isCanvasUnavailable(error);
  return (
    <div className="flex h-full flex-1 items-center justify-center px-4">
      <EmptyState
        icon={<Workflow size={24} strokeWidth={1.75} />}
        title={unavailable ? "这张画布打不开了" : "画布没加载出来"}
        description={unavailable ? "可能已被删除，或已不在你的查看范围内。" : userMessage(error, "请检查网络后重试。")}
        action={
          !unavailable && onRetry ? (
            <Button variant="anvil" onClick={onRetry}>
              重试
            </Button>
          ) : (
            <Button variant="anvil" onClick={() => navigate("/admin/usage")}>
              回到使用统计
            </Button>
          )
        }
      />
    </div>
  );
}

/**
 * /admin/canvases/:canvasId（第 4 批 spec §10.4，C55）：管理员只读查看他人画布。在管理中心闸门下、不在画布试点闸门下、
 * 不套画布侧栏；复用编辑页的文档仓库与事件流（只读模式），可以缩放、平移、框选、看节点浮层、打开完整预览（只能看）。
 * ?node= 由画布层里的 FocusNodeFromUrl 定位并打开浮层。读到的是自己的画布时换到编辑页。
 */
export function AdminReadonlyCanvasPage() {
  const { canvasId = "" } = useParams();
  const { search } = useLocation();
  const { query, gone, deps, runEvents } = useCanvasPage(canvasId);
  const doc = query.data;
  if (doc && !gone && !doc.readonly) {
    return <Navigate replace to={`/canvas/${encodeURIComponent(canvasId)}${search}`} />;
  }
  let body: ReactNode;
  if (gone) body = <AdminCanvasUnavailable />;
  else if (query.isError && doc === undefined) {
    body = <AdminCanvasUnavailable error={query.error} onRetry={() => void query.refetch()} />;
  } else if (doc === undefined) body = <EditorLoading />;
  else {
    body = (
      <CanvasDocProvider key={canvasId} doc={doc} deps={deps} runEvents={runEvents}>
        <CanvasEditor doc={doc} header={<AdminCanvasHeader doc={doc} />} />
      </CanvasDocProvider>
    );
  }
  return <div className="flex h-[calc(100vh-4rem)] min-h-0 flex-col bg-bg">{body}</div>;
}
