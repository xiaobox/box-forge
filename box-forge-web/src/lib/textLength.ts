/**
 * Count Unicode code points, matching Python's `len(str)` used by the API.
 * JavaScript's `string.length` counts UTF-16 code units and would count most
 * emoji twice, causing the browser to reject prompts the API still accepts.
 */
export function countUnicodeCodePoints(value: string): number {
  return Array.from(value).length;
}
