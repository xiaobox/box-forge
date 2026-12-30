import { Workflow } from "lucide-react";
import type { CanvasRef } from "../../lib/types";
import { ATTRIBUTION_BADGE_CLASS } from "../components/forge/attributionBadge";
import { canvasSourceText } from "./canvasSource";

/** 作品卡片上的来源小标签（spec §8 / C25）：两个字，悬停与读屏是完整来源；样式与同一行的项目角标一致。 */
export function CanvasSourceTag({ source }: { source: CanvasRef }) {
  const text = canvasSourceText(source);
  return (
    <span
      data-canvas-source
      title={text}
      className={`${ATTRIBUTION_BADGE_CLASS} whitespace-nowrap`}
    >
      <Workflow size={10} strokeWidth={1.75} aria-hidden />
      <span aria-hidden>画布</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
