import { apiJson } from "../../../lib/api";
import type { ModelPolicyOut, ModelPolicyUpdate, PolicyTreeOut } from "./types";

export function getPolicyTree(secondaryTeamId: string): Promise<PolicyTreeOut> {
  return apiJson<PolicyTreeOut>(`/api/v1/admin/model-policies/${secondaryTeamId}`);
}

export function putPolicy(
  secondaryTeamId: string,
  body: ModelPolicyUpdate,
): Promise<ModelPolicyOut> {
  return apiJson<ModelPolicyOut>(`/api/v1/admin/model-policies/${secondaryTeamId}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}
