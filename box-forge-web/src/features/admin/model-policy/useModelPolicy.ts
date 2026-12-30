import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import type { ModelCapability } from "../../../lib/types";
import { getPolicyTree, putPolicy } from "./api";
import { isModelAvailable } from "./policyReducer";
import { modelPolicyQueryKey } from "./queryKeys";
import type { ModelPolicyUpdate, PolicyTreeOut } from "./types";

/** 读某二级团队的模型权限策略树。无 teamId 不发请求（作用域未选定）。 */
export function useModelPolicyTree(secondaryTeamId: string | null) {
  return useQuery({
    queryKey: modelPolicyQueryKey(secondaryTeamId ?? "__none__"),
    queryFn: () => getPolicyTree(secondaryTeamId as string),
    enabled: !!secondaryTeamId,
    staleTime: 30 * 1000,
  });
}

/** 把整份策略快照投射回树缓存的 available 态（乐观更新 / 失败回滚共用）。 */
function projectTree(tree: PolicyTreeOut, body: ModelPolicyUpdate): PolicyTreeOut {
  const state = {
    default_new_models: body.default_new_models,
    disabled_model_ids: body.disabled_model_ids,
  };
  return {
    ...tree,
    default_new_models: { ...body.default_new_models },
    models: tree.models.map((m) => ({
      ...m,
      available: isModelAvailable(m.capability as ModelCapability, m.model_id, state),
    })),
  };
}

/**
 * 整份策略覆盖写（ADR-7 点即生效）：乐观更新策略树 + 成功后 invalidate 策略树、
 * ["models"] 与画布模型目录（让被配团队成员的模型列表与画布系列刷新）。失败回滚到 onMutate 前快照。
 */
export function useUpdateModelPolicy(secondaryTeamId: string) {
  const qc = useQueryClient();
  const key = modelPolicyQueryKey(secondaryTeamId);
  return useMutation({
    mutationFn: (body: ModelPolicyUpdate) => putPolicy(secondaryTeamId, body),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<PolicyTreeOut>(key);
      if (previous) qc.setQueryData<PolicyTreeOut>(key, projectTree(previous, body));
      return { previous };
    },
    onError: (_err, _body, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["models"] });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.canvasModels.key });
    },
  });
}
