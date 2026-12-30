import { isMockModel } from "./ProviderIcon";

/** 仅放开接口明确返回的模拟模型，未知厂商仍沿用默认筛选。 */
export function isSelectableModel(modelId: string): boolean {
  if (modelId.startsWith("mock/")) {
    return import.meta.env.DEV && import.meta.env.VITE_SHOW_MOCK_MODELS === "true";
  }
  return !isMockModel(modelId);
}
