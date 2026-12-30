export const DEFAULT_SEED_MIN = "0";
export const DEFAULT_SEED_MAX = "2147483647";

export function resolveSeedBounds(
  min?: string | null,
  max?: string | null,
): { min: string; max: string } {
  return {
    min: min && /^\d+$/.test(min) ? min : DEFAULT_SEED_MIN,
    max: max && /^\d+$/.test(max) ? max : DEFAULT_SEED_MAX,
  };
}

function formatDecimal(value: string): string {
  return BigInt(value).toLocaleString("en-US");
}

export function getSeedValidationError(
  value: string,
  min?: string | null,
  max?: string | null,
): string | null {
  const text = value.trim();
  if (text === "") return null;
  const bounds = resolveSeedBounds(min, max);
  const range = `${formatDecimal(bounds.min)} 到 ${formatDecimal(bounds.max)}`;
  if (!/^\d+$/.test(text)) return `请输入 ${range} 之间的整数`;

  const parsed = BigInt(text);
  if (parsed < BigInt(bounds.min) || parsed > BigInt(bounds.max)) {
    return `请输入 ${range} 之间的整数`;
  }
  return null;
}

export function sanitizeSeedInput(value: string, max?: string | null): string {
  const digits = value.replace(/[^0-9]/g, "");
  const { max: resolvedMax } = resolveSeedBounds(null, max);
  // 比上限多留一位：越界粘贴不会被静默截成“看似合法”的数，输入框能显示错误态。
  return digits.slice(0, resolvedMax.length + 1);
}
