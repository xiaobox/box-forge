import type { ReactNode } from "react";
import { cx } from "../../../shared/components/forge/utils";
import { thumbnailLayout } from "../lib/thumbnailLayout";
import type { CanvasThumbnail, CanvasThumbNode } from "../types";

/** 叠在实底上的一层：输入节点中性、生成节点 ember、便签只有虚线边（接口约定「画布 → 首页」）。 */
const GROUP_CLASS: Record<CanvasThumbNode["group"], string> = {
  input: "fill-fg-subtle/15 stroke-fg-subtle/35",
  generate: "fill-ember-500/25 stroke-ember-500/45",
  note: "fill-transparent stroke-fg-subtle/35",
};

/** 画布坐标里的最小取景（16:10，与卡片同比例）：约三列节点宽，节点少时按真实比例显示而不是铺满卡片。 */
const MIN_VIEW = { width: 960, height: 600 };

interface Props {
  thumbnail: CanvasThumbnail | null;
  /** 放在卡片里当装饰：对读屏隐藏（卡片自己的名字与时间已说明是哪张画布）。 */
  decorative?: boolean;
  /** 取景框外观（边线、底色）。 */
  className?: string;
  /** 叠在缩略图上的角标，如「置顶」。 */
  children?: ReactNode;
}

/**
 * 首页卡片的流程缩略图：节点与连线实时绘制（spec §9.2），描边宽度不随缩放变化。
 * 自带固定 16:10 取景框，空白与有节点时同一个框（卡片等高的前提）；SVG 绝对定位铺满框，内容再高也撑不开卡片。
 * 连线画在节点下面，节点先垫一层实底，交叉的连线不会透出节点。
 */
export function FlowThumbnail({ thumbnail, decorative = false, className, children }: Props) {
  const layout = thumbnail ? thumbnailLayout(thumbnail, 24, MIN_VIEW) : null;
  return (
    <div className={cx("relative aspect-[16/10] overflow-hidden", className)}>
      {layout ? (
        <svg
          viewBox={layout.viewBox}
          preserveAspectRatio="xMidYMid meet"
          {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": "流程缩略图" })}
          className="absolute inset-0 h-full w-full p-4"
        >
          {layout.paths.map((d, i) => (
            <path key={i} d={d} className="fill-none stroke-fg-subtle/50" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
          ))}
          {layout.nodes.map((n, i) => (
            <g key={i} data-thumb-node>
              <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={16} className="fill-surface" />
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={n.h}
                rx={16}
                className={GROUP_CLASS[n.group]}
                strokeWidth={1}
                strokeDasharray={n.group === "note" ? "4 3" : undefined}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </svg>
      ) : (
        <div aria-hidden={decorative || undefined} className="absolute inset-0 flex items-center justify-center text-2xs text-fg-subtle">
          空白画布
        </div>
      )}
      {children}
    </div>
  );
}
