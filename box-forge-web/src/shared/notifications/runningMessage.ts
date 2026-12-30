/** 把 SSE 运行中 transient warning 的原始 message 归一成用户友好文案。
 *
 * 该 message 渠道两类来源：
 *  - asset persist 重试：已是友好中文（如「模型已返回，正在重试保存到作品库」）→ 原样展示
 *  - 上游瞬时网络/5xx 抖动：原始技术串（如 "network error: ConnectError"）→ 不暴露,
 *    统一显示「网络波动，正在自动重试…」(用户文案不露工程术语)
 * 判定：含 CJK 视为已友好;否则视为技术串归一。
 */
const CJK = /[一-鿿]/;

export function friendlyRunningMessage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (CJK.test(trimmed)) return trimmed;
  return "网络波动，正在自动重试…";
}
