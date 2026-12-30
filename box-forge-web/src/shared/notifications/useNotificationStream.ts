import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../../features/auth/store";
import { subscribeNotificationStream } from "./sseClient";
import { useNotificationStore } from "./store";
import { fromRawEvent } from "./types";
import { maybeShowOsNotification } from "./osNotification";
import { fireAssetDeleted } from "./cacheInvalidate";

/**
 * AppShell 顶层挂载：
 * - 已登录时打开 /api/v1/sse/user/notifications 长连接
 * - 收到事件 → store.push + 视情况弹桌面通知
 * - 登出 / unmount 时 abort
 */
export function useNotificationStream(): void {
  const token = useAuthStore((s) => s.token);
  const ownerUserId = useAuthStore((s) => s.user?.id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!token || !ownerUserId) return;
    const ac = new AbortController();
    const push = useNotificationStore.getState().push;

    void subscribeNotificationStream({
      url: "/api/v1/sse/user/notifications",
      signal: ac.signal,
      onEvent: (event) => {
        const current = useAuthStore.getState();
        // auth 切换到 effect cleanup 之间也可能收到旧流事件。
        if (ac.signal.aborted || current.token !== token || current.user?.id !== ownerUserId) return;
        if (event.type === "asset_deleted") {
          fireAssetDeleted(event.payload.asset_id, event.payload.generation_id);
          void queryClient.invalidateQueries({ queryKey: ["favorites"] });
          void queryClient.invalidateQueries({ queryKey: ["collections"] });
          void queryClient.invalidateQueries({
            queryKey: ["assets", "generated-audio-candidates"],
          });
          // 生成页结果组件读 ["generation", id] 详情缓存；跨 tab 删除靠这条失效自愈
          // （后端 GET /generations/{id} 会过滤软删 asset，重拉即得正确列表）。
          if (event.payload.generation_id) {
            void queryClient.invalidateQueries({
              queryKey: ["generation", event.payload.generation_id],
            });
          }
          return;
        }
        if (event.payload.owner_user_id !== ownerUserId) return;
        const parsed = fromRawEvent(event);
        push(parsed, ownerUserId);
        // ["generations"] 前缀覆盖 Library infinite query + in-flight 徽标查询。
        // 默认 refetchType:"active" 立即重拉所有挂载中的匹配 query —— 停留在
        // Library 页等生成完成的用户应该立刻看到新作品，不是等 staleTime 过期
        // 或切页面才刷新。重拉成本已由 useLibraryQuery 的 maxPages:8 封顶 +
        // 完成事件本身低频（单次生成完成，非高频轮询），不会引发请求风暴。
        void queryClient.invalidateQueries({ queryKey: ["generations"] });
        void queryClient.invalidateQueries({
          queryKey: ["generation", parsed.generationId],
        });
        if (parsed.kind === "audio") {
          void queryClient.invalidateQueries({
            queryKey: ["assets", "generated-audio-candidates"],
          });
        }
        const fullItem = useNotificationStore.getState().items.find(
          (n) => n.id === parsed.id,
        );
        if (!fullItem) return;
        maybeShowOsNotification(fullItem, {
          osEnabled: useNotificationStore.getState().osEnabled,
          onClickTarget: (targetPath) => {
            navigate(targetPath);
          },
        });
      },
    });

    return () => {
      ac.abort();
    };
  }, [token, ownerUserId, navigate, queryClient]);
}
