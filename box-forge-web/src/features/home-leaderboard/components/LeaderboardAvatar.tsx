import { useState } from "react";
import type { CSSProperties } from "react";

interface Props {
  name: string;
  avatarUrl: string | null;
  size?: "sm" | "lg" | "xl";
}

/** 排行榜里名字已外显，头像兜底只取 1 字做色块标识，避免视觉重复。 */
function initials(name: string): string {
  const head = name.split("·")[0]?.trim() || name;
  return Array.from(head).slice(0, 1).join("") || "?";
}

/** 由名字派生稳定色相，给兜底头像上色 —— 每人一色，像飞书的名字渐变圆。 */
function hueOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

/** 排行榜头像：有飞书头像走 <img>（no-referrer 防 403，裂图回退首字）；
 *  否则渲染名字渐变圆。名字不再以文本重复出现，故全名挂在 title/aria 上（hover + 无障碍可读）。 */
export function LeaderboardAvatar({ name, avatarUrl, size = "sm" }: Props) {
  const [failed, setFailed] = useState(false);
  const cls = `lb-avatar lb-avatar--${size}`;

  if (avatarUrl && !failed) {
    return (
      <img
        className={cls}
        src={avatarUrl}
        alt={name}
        title={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className={`${cls} lb-avatar--fallback`}
      style={{ "--lb-hue": hueOf(name) } as CSSProperties}
      title={name}
      aria-label={name}
    >
      {initials(name)}
    </span>
  );
}
