import { useQueryClient } from "@tanstack/react-query";
import { Workflow } from "lucide-react";
import { useEffect } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button, EmptyState, Skeleton } from "../../../shared/components/forge";
import { adminCanvasPath } from "../../../shared/generations/routes";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { userMessage } from "../../../lib/userMessage";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";
import { CanvasDocProvider } from "../store/CanvasDocProvider";
import { CanvasEditor } from "./CanvasEditor";
import { useCanvasPage } from "./useCanvasPage";

export function EditorLoading() {
  return (
    <div className="flex h-full flex-1 flex-col" aria-busy="true" aria-label="正在打开画布">
      <div className="flex h-12 items-center gap-3 border-b border-border px-3">
        <Skeleton className="h-5 w-40 rounded-md" />
        <Skeleton className="h-5 w-24 rounded-md" />
      </div>
      <div className="flex-1 bg-bg" />
    </div>
  );
}

const UNAVAILABLE_TITLE = "这张画布打不开了";
const UNAVAILABLE_REASON = "可能已被删除，或你暂时没有访问权限。";

function CanvasLoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const navigate = useNavigate();
  const unavailable = isCanvasUnavailable(error);
  return (
    <div className="flex h-full flex-1 items-center justify-center px-4">
      <EmptyState
        icon={<Workflow size={24} strokeWidth={1.75} />}
        title={unavailable ? UNAVAILABLE_TITLE : "画布没加载出来"}
        description={unavailable ? UNAVAILABLE_REASON : userMessage(error, "请检查网络后重试。")}
        action={
          unavailable ? (
            <Button variant="anvil" onClick={() => navigate("/canvas")}>
              回到画布首页
            </Button>
          ) : (
            <Button variant="anvil" onClick={onRetry}>
              重试
            </Button>
          )
        }
      />
    </div>
  );
}

/**
 * 编辑中画布打不开了（在别处被删了，或访问权限被收回）：编辑器已经卸下（推送随之关闭），
 * 侧栏列表重新拉取。两种原因前端分不清也不必分清，说明不下定论。
 * 登录信息也重取一次：团队试点被关（403）后回首页，导航与准入按最新的开通状态显示。
 * 事件流连接回 403 时拿不到状态码，所以不分原因一律重取，删除的情况只是多一次请求。
 */
function CanvasGone() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.canvasList.key });
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.authMe.key });
  }, [queryClient]);
  return (
    <div className="flex h-full flex-1 items-center justify-center px-4">
      <EmptyState
        icon={<Workflow size={24} strokeWidth={1.75} />}
        title={UNAVAILABLE_TITLE}
        description={`${UNAVAILABLE_REASON}最后几处改动可能没有保存。`}
        action={
          <Button variant="anvil" onClick={() => navigate("/canvas")}>
            回到画布首页
          </Button>
        }
      />
    </div>
  );
}

/** /canvas/:canvasId。换画布（侧栏点另一张）整页按画布重挂：选中、视角、撤销栈都跟着换。 */
export function CanvasEditorPage() {
  const { canvasId = "" } = useParams();
  const { search } = useLocation();
  const { query, gone, deps, runEvents } = useCanvasPage(canvasId);
  if (gone) return <CanvasGone />;
  if (query.isError && query.data === undefined) {
    return <CanvasLoadFailed error={query.error} onRetry={() => void query.refetch()} />;
  }
  // 通过试点准入的管理员打开他人画布（旧的 /canvas/<id> 链接）：换到管理中心的只读页，保留 ?node=（第 4 批 §10.4 / C55）
  if (query.data?.readonly) return <Navigate replace to={`${adminCanvasPath(canvasId)}${search}`} />;
  return (
    <CanvasDocProvider key={canvasId} doc={query.data} deps={deps} runEvents={runEvents}>
      {query.data ? <CanvasEditor doc={query.data} /> : <EditorLoading />}
    </CanvasDocProvider>
  );
}
