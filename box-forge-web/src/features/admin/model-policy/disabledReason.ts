/**
 * 模型不可用原因链（产品语言，禁工程术语——兼容性约束）。
 * 优先级仍按类型 > 厂商 > 模型（spec §3.2），但 UI 统一只展示关闭状态，
 * 避免同一棵权限树里出现「整类 / 整组 / 单独」三套词。
 */
export function modelUnavailableReason(opts: {
  typeOff: boolean;
  vendorAllOff: boolean;
  modelDisabled: boolean;
}): string {
  if (opts.typeOff || opts.vendorAllOff || opts.modelDisabled) return "已关闭";
  return "";
}
