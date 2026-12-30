// 三级联动的纯逻辑（spec §3.1 真值表 + §4.2 区分）——与 UI 解耦，可单测。
//
// 存储真源 = 单行 `{default_new_models, disabled_model_ids}`：
//   - image/video/digital_human: default_new_models[cap] = false 即「整类关闭」；
//     缺省 / true 都开。
//   - audio: 缺省关闭，只有 true 才开（语音生成需管理员显式分配）。
//   - disabled_model_ids = opt-out 集合，仅存被显式关闭的 logical_id。
// 厂商级开关是 UI 批量语法糖（批量增删该厂商模型的 disabled 成员），存储层不单独存厂商维度。
//
// 有效可用判定镜像后端 `is_model_available`（team_model_policy_service.py）：
//   可用(m) ⇔ capability 默认开关打开  ∧  m.logical_id ∉ disabled_model_ids

import type { ModelCapability } from "../../../lib/types";
import type { PolicyTreeOut } from "./types";

/** 编辑态的策略快照（= PUT body 形态）。 */
export interface PolicyState {
  default_new_models: Partial<Record<ModelCapability, boolean>>;
  disabled_model_ids: string[];
}

/** 三级树渲染 / 批量操作所需的目录条目（来自 GET 树或 ModelInfo）。 */
export interface PolicyCatalogModel {
  model_id: string;
  capability: ModelCapability;
  vendor: string;
}

export type PolicyAction =
  | { type: "toggle-type"; capability: ModelCapability }
  | { type: "toggle-vendor"; capability: ModelCapability; vendor: string }
  | { type: "toggle-model"; capability: ModelCapability; modelId: string };

export function isCapabilityOpen(capability: ModelCapability, state: PolicyState): boolean {
  const flag = state.default_new_models[capability];
  return capability === "audio" ? flag === true : flag !== false;
}

/** 镜像后端 is_model_available：类型未关 ∧ 模型未被显式禁用。 */
export function isModelAvailable(
  capability: ModelCapability,
  modelId: string,
  state: PolicyState,
): boolean {
  if (!isCapabilityOpen(capability, state)) return false;
  return !state.disabled_model_ids.includes(modelId);
}

/**
 * 从 GET 策略树重建本地编辑态。
 * default_new_models 直接搬。disabled 集只能从「类型未关 ∧ 不可用」的模型重建——
 * 类型整类关时后端把该类全模型标 available=false，无法区分单模型是否曾被显式禁用，
 * 故此时不把它们当单模型禁用（与后端契约一致，§4.2 的 flag 维度已表达整类关）。
 */
export function policyStateFromTree(tree: PolicyTreeOut): PolicyState {
  const defaultNewModels = { ...tree.default_new_models };
  const disabled = tree.models
    .filter(
      (m) =>
        !m.available &&
        isCapabilityOpen(m.capability as ModelCapability, {
          default_new_models: defaultNewModels,
          disabled_model_ids: [],
        }),
    )
    .map((m) => m.model_id);
  return {
    default_new_models: defaultNewModels,
    disabled_model_ids: disabled,
  };
}

function modelsOfCapability(
  catalog: PolicyCatalogModel[],
  capability: ModelCapability,
): string[] {
  return catalog.filter((m) => m.capability === capability).map((m) => m.model_id);
}

function modelsOfVendor(
  catalog: PolicyCatalogModel[],
  capability: ModelCapability,
  vendor: string,
): string[] {
  return catalog
    .filter((m) => m.capability === capability && m.vendor === vendor)
    .map((m) => m.model_id);
}

/** 某能力类型下当前「有效可用」（三级 AND）的模型 id（保持 catalog 顺序）。 */
function availableModelIds(
  state: PolicyState,
  capability: ModelCapability,
  capModels: string[],
): string[] {
  return capModels.filter((id) => isModelAvailable(capability, id, state));
}

/**
 * 三级开关的统一收口：把某能力类型「期望可用的模型集合」normalize 成 (flag, disabled)。
 *
 * - flag 置 true（该类不再隐藏；ADR-6 新模型默认开）。
 * - 本类 disabled = 该类全集 − 期望可用集（即「期望关闭」的本类 catalog 模型）。
 * - 其它能力类型的 disabled 成员、以及本类 catalog 之外的孤儿 id，原样保留。
 *
 * 关键不变量：「开某子集」只改子集 + 同类被排除项，绝不牵动子集外模型的可用性。
 * 尤其当 flag 从 false 翻 true 时，原本整类皆关、disabled 多为空——若不显式把非目标模型
 * 写进 disabled，它们会随 flag=true 一起「复活」（这正是单模型 / 厂商 / 整类三处反复出现的
 * 同一类 bug 的根因）。三个 action 都经此收口，行为一致、不会再按下葫芦浮起瓢。
 */
function normalizeAvailability(
  state: PolicyState,
  capability: ModelCapability,
  capModels: string[],
  onIds: Iterable<string>,
): PolicyState {
  const onSet = new Set(onIds);
  const capSet = new Set(capModels);
  const otherCapDisabled = state.disabled_model_ids.filter((id) => !capSet.has(id));
  const thisCapDisabled = capModels.filter((id) => !onSet.has(id));
  return {
    default_new_models: { ...state.default_new_models, [capability]: true },
    disabled_model_ids: [...otherCapDisabled, ...thisCapDisabled],
  };
}

export function reducePolicyToggle(
  state: PolicyState,
  action: PolicyAction,
  catalog: PolicyCatalogModel[],
): PolicyState {
  const capability = action.capability;
  const capModels = modelsOfCapability(catalog, capability);
  const available = availableModelIds(state, capability, capModels);
  const availableSet = new Set(available);

  switch (action.type) {
    case "toggle-type": {
      // 父级是开关语义：只要当前还有模型可用，点击就是关闭整类；
      // 只有 0/N 可用时点击才打开整类。避免「部分开启」点击后反而全开的误导。
      const anyOn = available.length > 0;
      if (anyOn) {
        // 开启 / 部分开启 → 隐藏整类：仅写 flag=false，dormant disabled 原样保留（§4.2 的整类闸门）。
        return {
          default_new_models: { ...state.default_new_models, [capability]: false },
          disabled_model_ids: [...state.disabled_model_ids],
        };
      }
      // 隐藏 / 现有全关 → 整类全开（填满）。
      return normalizeAvailability(state, capability, capModels, capModels);
    }

    case "toggle-vendor": {
      const vendorModels = modelsOfVendor(catalog, capability, action.vendor);
      const vendorAllOn =
        vendorModels.length > 0 && vendorModels.every((id) => availableSet.has(id));
      const vendorSet = new Set(vendorModels);
      const onIds = vendorAllOn
        ? available.filter((id) => !vendorSet.has(id)) // 全开 → 全关该厂商（同类其它厂商不动）
        : [...available, ...vendorModels]; // 含禁用 / 类型关 → 全开该厂商（同类其它厂商不动）
      return normalizeAvailability(state, capability, capModels, onIds);
    }

    case "toggle-model": {
      const isOn = availableSet.has(action.modelId);
      const onIds = isOn
        ? available.filter((id) => id !== action.modelId) // 单关
        : [...available, action.modelId]; // 单开
      return normalizeAvailability(state, capability, capModels, onIds);
    }
  }
}
