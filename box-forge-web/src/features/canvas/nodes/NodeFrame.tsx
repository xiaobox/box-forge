import type { ReactNode } from "react";
import { cx } from "../../../shared/components/forge/utils";
import { NODE_SPECS } from "../lib/nodeRegistry";
import { TONE_CHIP_CLASS } from "../lib/nodeTone";
import type { NodeType } from "../types";

interface Props {
  type: NodeType;
  name: string;
  selected: boolean;
  readonly?: boolean;
  /** 头部右侧小角标（模型问题、运行状态等）。 */
  badge?: ReactNode;
  /** 生成节点的运行状态描边（spec §9.7）；选中时仍按选中描边。 */
  status?: "busy" | "failed" | "stale" | null;
  /** xyflow Handle，由 CanvasNodeCard 注入（NodeFrame 本身不依赖 React Flow 上下文，便于单测）。 */
  ports?: ReactNode;
  children?: ReactNode;
}

/** 画布节点卡片外框（接口约定「画布」节点卡片规格）。 */
export function NodeFrame({ type, name, selected, readonly = false, badge, status, ports, children }: Props) {
  const spec = NODE_SPECS[type];
  const Icon = spec.icon;
  const isNote = spec.group === "note";
  return (
    <div
      data-node-type={type}
      data-selected={selected || undefined}
      data-readonly={readonly || undefined}
      data-status={status ?? undefined}
      style={{ width: spec.width }}
      className={cx(
        "relative rounded-lg border text-fg transition-[border-color,box-shadow] duration-instant",
        // 便签是贴在画布上的说明，不是工作节点：不带投影，只靠虚线边认出来（深色下 border-strong 的虚线看不见，改用 fg-subtle）。
        // 底色是 surface-2 60% 叠在不透明的画布底色上（同色两段的渐变 = 一层实色叠加，不是装饰渐变）：
        // 单独放着看起来与画布上直接铺 60% 一样；压在别的卡片上时下面的字不透上来。
        isNote
          ? "border-dashed bg-bg bg-gradient-to-b from-surface-2/60 to-surface-2/60"
          : "bg-surface shadow-elev-1",
        selected
          ? "border-ember-500/70 ring-2 ring-ember-500/15"
          : status === "busy"
            ? "border-spark-500/60"
            : status === "failed"
              ? "border-error/60"
              : status === "stale"
                ? "border-warning/60"
                : isNote
                  ? "border-fg-subtle/40 hover:border-fg-subtle/70"
                  : "border-border hover:border-border-strong",
      )}
    >
      <header className="flex h-9 items-center gap-2 px-3">
        <span
          aria-hidden
          data-node-chip
          className={cx("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm", TONE_CHIP_CLASS[spec.tone])}
        >
          <Icon size={12} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={name}>
          {name}
        </span>
        {badge}
      </header>
      {children != null && children !== false && (
        <div data-node-body className="px-3 pb-3">
          {children}
        </div>
      )}
      {ports}
    </div>
  );
}
