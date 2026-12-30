import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Workflow } from "lucide-react";
import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../../lib/api";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { Button, buttonClassName, EmptyState } from "../../../shared/components/forge";
import { getNodeRunLocation } from "../api";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";

/**
 * /canvas/node-runs/:id（D8）：换成画布与节点后替换跳到 /canvas/{id}?node=…；画布删了或没权限时说明。
 * 节点运行的位置不会变，但画布会被删：这一页不留缓存，每次点进来都重新问一次。
 */
export function NodeRunRedirectPage() {
  const { nodeRunId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const location = useQuery({
    queryKey: [...QUERY_KEYS.canvasNodeRunLocation.key, nodeRunId],
    queryFn: () => getNodeRunLocation(nodeRunId),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const { data } = location;
  useEffect(() => {
    if (!data) return;
    // 手上缓存的画布可能早于这个节点（离开画布后才加的节点还没补上）：丢掉它，编辑页按最新的画布打开，节点才找得到
    queryClient.removeQueries({ queryKey: [...QUERY_KEYS.canvasDoc.key, data.canvas_id], exact: true });
    navigate(`/canvas/${encodeURIComponent(data.canvas_id)}?node=${encodeURIComponent(data.node_id)}`, { replace: true });
  }, [data, navigate, queryClient]);

  // 团队的画布试点被关了（403）：登录信息重取一次，顶栏入口与画布闸门按最新的开通状态显示（同编辑页 CanvasGone）
  const revoked = location.error instanceof ApiError && location.error.status === 403;
  useEffect(() => {
    if (revoked) void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.authMe.key });
  }, [revoked, queryClient]);

  // 点了「重试」：没有拿到过位置时重新请求会回到「加载中」，这里留在出错说明上、按钮显示进行中
  const retrying = location.isPending && location.isFetching && location.errorUpdatedAt > 0;
  if (location.isError || retrying) {
    const gone = isCanvasUnavailable(location.error);
    return (
      <div className="flex h-full flex-1 items-center justify-center px-4">
        <EmptyState
          icon={<Workflow size={24} strokeWidth={1.75} />}
          title={gone ? "这个任务所在的画布已删除，或你没有权限查看" : "没能打开这个任务，请稍后重试"}
          action={
            gone ? (
              <Link to="/canvas" className={buttonClassName({ variant: "anvil", size: "md" })}>
                回画布首页
              </Link>
            ) : (
              <Button variant="anvil" size="md" loading={retrying} onClick={() => void location.refetch()}>
                重试
              </Button>
            )
          }
        />
      </div>
    );
  }
  return (
    <div role="status" className="flex h-full flex-1 items-center justify-center p-8 text-sm text-fg-muted">
      正在打开画布…
    </div>
  );
}
