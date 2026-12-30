import { useEffect, useState } from "react";
import { swatchHex } from "../../projectColors";

interface Props {
  name: string;
  color: string | null;
  iconUrl?: string | null;
  /** sm=20px 详情视图；md=44px 管理中心卡片。默认 sm。 */
  size?: "sm" | "md";
  /** 当紧邻文字标签已提供无障碍名称时传 true，避免图标二次播报。 */
  decorative?: boolean;
  className?: string;
}

const SIZE: Record<"sm" | "md", { box: string; text: string; rounded: string }> = {
  sm: { box: "h-5 w-5", text: "text-2xs", rounded: "rounded-md" },
  md: { box: "h-11 w-11", text: "text-lg", rounded: "rounded-lg" },
};

/** 项目图标：有上传图标渲染图片，否则色块底 + 项目名首字。详情视图与管理中心共用。 */
export function ProjectIcon({
  name,
  color,
  iconUrl,
  size = "sm",
  decorative = false,
  className = "",
}: Props) {
  const s = SIZE[size];
  const initial = name.trim().charAt(0) || "?";
  // 预签名 icon URL 可能过期/失效；加载失败回退色块兜底（对齐项目 onError 链约定）。
  // 仅在 iconUrl 这个外部信号变化时重置失败态。
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => setImgFailed(false), [iconUrl]);
  if (iconUrl && !imgFailed) {
    return (
      <img
        src={iconUrl}
        alt={decorative ? "" : name}
        aria-hidden={decorative ? true : undefined}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={`${s.box} ${s.rounded} shrink-0 border border-border object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`flex ${s.box} ${s.rounded} shrink-0 items-center justify-center font-bold text-fg-on-ember ${s.text} ${className}`}
      style={{ backgroundColor: swatchHex(color) }}
    >
      {initial}
    </span>
  );
}
