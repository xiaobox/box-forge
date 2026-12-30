/** 槽位引用里的连线 id（{ edge }），不是连线引用为 null。 */
export function edgeOf(ref: unknown): string | null {
  return typeof ref === "object" && ref !== null && "edge" in ref ? String((ref as { edge: unknown }).edge) : null;
}

/** 槽位引用里的素材 id（{ asset }），不是本机附件为 null。 */
export function assetOf(ref: unknown): string | null {
  return typeof ref === "object" && ref !== null && "asset" in ref ? String((ref as { asset: unknown }).asset) : null;
}
