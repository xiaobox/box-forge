const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** 节点 / 连线 id：12 位随机串，前端生成（spec §3.2）。 */
export function newElementId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let out = "";
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length];
  return out;
}
