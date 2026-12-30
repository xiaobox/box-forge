import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { userScopeKey } from "../../../lib/userScopeKey";
import type { ModelInfo } from "../../../lib/types";
import { useAuthStore } from "../../auth/store";
import { listModels, modelsQueryKey } from "../../text-to-image/api";
import { getCanvasModels } from "../api";
import type { GenerateNode } from "../lib/generateNodes";
import { cardModelName } from "../lib/modelCatalog";
import type { CanvasModelCatalog } from "../types";

const CATALOG_STALE_MS = 5 * 60_000;

export interface CanvasModels {
  catalog: CanvasModelCatalog | undefined;
  models: ReadonlyMap<string, ModelInfo>;
  isLoading: boolean;
  isError: boolean;
}

type AuthUser = ReturnType<typeof useAuthStore.getState>["user"];

/** 画布模型目录的查询键：按用户范围（换团队 / 角色后不串）。不在组件里的地方（附件落下时复查上限）按它读缓存。 */
export function canvasModelsKey(user: AuthUser) {
  return [...QUERY_KEYS.canvasModels.key, ...userScopeKey(user)] as const;
}

/** 目录与能力表的查询选项：浮层读取与编辑页预取共用一份，缓存时长不会两处各写各的。 */
function catalogQuery(user: AuthUser) {
  return queryOptions({ queryKey: canvasModelsKey(user), queryFn: getCanvasModels, staleTime: CATALOG_STALE_MS });
}

function modelInfoQuery(user: AuthUser) {
  return queryOptions({ queryKey: modelsQueryKey(user), queryFn: listModels });
}

/** 画布模型目录 + 每个具体模型的能力声明（与生成页共用 /models 缓存）。按用户范围缓存：换团队 / 角色后不串。 */
export function useCanvasModels(): CanvasModels {
  const user = useAuthStore((s) => s.user);
  const catalog = useQuery(catalogQuery(user));
  const models = useQuery(modelInfoQuery(user));
  const byId = useMemo(() => new Map((models.data ?? []).map((m) => [m.model_id, m])), [models.data]);
  return {
    catalog: catalog.data,
    models: byId,
    isLoading: catalog.isLoading || models.isLoading,
    isError: catalog.isError || models.isError,
  };
}

/**
 * 卡片上的模型名（A-11）：与浮层同一份目录查询（许多张卡片只取一次、走缓存）；选择器只给出名字，
 * 目录重取而名字没变时卡片不重渲染。只读画布也显示（按看的人的目录：看的人无权的模型不显示名字）。
 */
export function useCardModelName(node: GenerateNode): string | null {
  const user = useAuthStore((s) => s.user);
  const { data } = useQuery({ ...catalogQuery(user), select: (catalog: CanvasModelCatalog) => cardModelName(node, catalog) });
  return data ?? null;
}

/**
 * 编辑页一打开就把模型目录与能力表取进缓存：新建节点时按缓存选默认模型（不在新建那一刻等请求）。
 * 只读查看不新建节点，不取。
 */
export function usePrefetchCanvasModels(enabled: boolean): void {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    void queryClient.prefetchQuery(catalogQuery(user));
    void queryClient.prefetchQuery(modelInfoQuery(user));
  }, [enabled, queryClient, user]);
}

/** 已经取到的模型目录与模型能力表（读缓存，不另发请求）：组件之外的地方（新建节点选默认模型）用。 */
export function readCachedCanvasModels(queryClient: QueryClient): {
  catalog: CanvasModelCatalog | undefined;
  models: ReadonlyMap<string, ModelInfo>;
} {
  const user = useAuthStore.getState().user;
  const catalog = queryClient.getQueryData<CanvasModelCatalog>(canvasModelsKey(user));
  const list = queryClient.getQueryData<ModelInfo[]>(modelsQueryKey(user)) ?? [];
  return { catalog, models: new Map(list.map((m) => [m.model_id, m])) };
}
