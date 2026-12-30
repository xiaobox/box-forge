// mirror 后端 schemas/model_policy.py（F7 spec §5.7）。
// 三级联动的存储真源是 `{default_new_models, disabled_model_ids}` 单行 JSON；
// GET 读策略树（含每模型派生 available 态），PUT 整份覆盖写（ADR-7 点即生效）。

import type { ModelCapability } from "../../../lib/types";

/** GET /admin/model-policies/{id} 树里的一条模型（mirror PolicyTreeModel）。 */
export interface PolicyTreeModel {
  model_id: string;
  display_name: string;
  vendor: string;
  capability: string;
  /** 当前团队策略下是否可用 = 类型未关 ∧ 未被显式禁用（后端 is_model_available 派生）。 */
  available: boolean;
}

/** GET 响应（mirror PolicyTreeOut）。 */
export interface PolicyTreeOut {
  secondary_team_id: string;
  default_new_models: Partial<Record<ModelCapability, boolean>>;
  models: PolicyTreeModel[];
}

/** PUT 请求体（mirror ModelPolicyUpdate）= 本地编辑态的完整策略快照。 */
export interface ModelPolicyUpdate {
  default_new_models: Partial<Record<ModelCapability, boolean>>;
  disabled_model_ids: string[];
}

/** PUT 响应（mirror ModelPolicyOut）。 */
export interface ModelPolicyOut {
  secondary_team_id: string;
  default_new_models: Partial<Record<ModelCapability, boolean>>;
  disabled_model_ids: string[];
}
