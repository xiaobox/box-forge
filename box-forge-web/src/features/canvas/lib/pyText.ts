/** Python str.strip() 去掉的空白（str.isspace 为真的字符），与服务端 valid_name / Dropdown 规则一致；不含 U+FEFF。 */
const PY_SPACE = "\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const LEADING = new RegExp(`^[${PY_SPACE}]+`);
const TRAILING = new RegExp(`[${PY_SPACE}]+$`);

/** 与服务端同一口径的去首尾空白（JS 的 trim 会多去 U+FEFF、少去 \x1c–\x1f 与 \x85）。 */
export function pyStrip(text: string): string {
  return text.replace(LEADING, "").replace(TRAILING, "");
}

/** 服务端存不了 NUL（PostgreSQL 文本与 JSONB），前端先拦下。 */
export function hasNul(text: string): boolean {
  return text.includes("\u0000");
}
