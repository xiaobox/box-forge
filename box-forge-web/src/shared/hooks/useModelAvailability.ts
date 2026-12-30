import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { apiJson } from "../../lib/api";
import type { ModelAvailability } from "../../lib/types";

export const MODEL_AVAILABILITY_QUERY_KEY = ["models", "availability"] as const;

/**
 * 平台级模型可用集（未过 F7 团队权限）。
 * 判定语义：model_id 不在集合里 → 平台已下架（禁用做同款/再次生成）；
 * 团队权限关闭 ≠ 已下架（那种情况仍在集合里，不禁用）。
 * fail-open：加载中 / 失败一律按「可用」处理，不因网络抖动锁按钮。
 */
export function useModelAvailability() {
  const query = useQuery({
    queryKey: MODEL_AVAILABILITY_QUERY_KEY,
    queryFn: () => apiJson<ModelAvailability>("/api/v1/models/availability"),
    staleTime: 30 * 60 * 1000,
  });
  const platformIds = useMemo(
    () => (query.data ? new Set(query.data.platform_model_ids) : null),
    [query.data],
  );
  const isModelOffline = useCallback(
    (modelId: string) => (platformIds ? !platformIds.has(modelId) : false),
    [platformIds],
  );
  return { isModelOffline };
}
