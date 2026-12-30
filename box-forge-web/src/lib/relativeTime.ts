export function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  // 客户端时钟可能慢于服务器（created_at 在未来几秒），clamp 到 0 防「-N 秒前」
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} 秒前`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}
