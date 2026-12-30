import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Tooltip from "@radix-ui/react-tooltip";
import { RouterProvider } from "react-router-dom";
import { router } from "./router";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // SSE 通知流(useNotificationStream)在每条事件时已 invalidate ["generations"],
      // delete sync 走 onAssetDeleted 跨 tab 桥;
      // staleTime 拉到 60s 减少 background refetch 噪声(原 30s 太短)
      staleTime: 60_000,
      // SSE(通知流/发现页事件流)是数据变更的真源;窗口聚焦重拉只会造成
      // infinite query 全页串行重放(单用户半小时 300+ 重复请求,spec 2026-07-07 §2.5)
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Tooltip.Provider delayDuration={200} skipDelayDuration={300}>
        <RouterProvider router={router} />
      </Tooltip.Provider>
    </QueryClientProvider>
  );
}
