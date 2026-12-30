import { cx } from "../../../shared/components/forge/utils";
import type { GenerateNode } from "../lib/generateNodes";
import { badgeOf, isUnfilledInput } from "../lib/nodeStatus";
import { useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasNodeState } from "../types";

const TONE = {
  warn: "bg-warning/10 text-warning",
  busy: "bg-spark-500/10 text-spark-text",
  error: "bg-error/10 text-error",
  muted: "bg-surface-2 text-fg-muted",
} as const;

function Badge({ text, tone }: { text: string; tone: keyof typeof TONE }) {
  return (
    <span data-badge className={cx("shrink-0 rounded-full px-1.5 py-0.5 text-2xs", TONE[tone])}>
      {text}
    </span>
  );
}

/** 生成节点卡片头部的一个角标（spec §9.7）；状态由卡片外框订阅后传进来。 */
export function NodeStatusBadge({
  node,
  state,
  waitingUpstream,
}: {
  node: GenerateNode;
  state: CanvasNodeState | undefined;
  waitingUpstream?: boolean;
}) {
  const badge = badgeOf(node, state, { waitingUpstream });
  return badge ? <Badge text={badge.text} tone={badge.tone} /> : null;
}

/**
 * 输入节点卡片头部的「未填」（A-9）：内容为空、并且已经连向生成节点；与「未选择模型」同一套样式。
 * 选择器只返回真假：别处写入不改变它时这张卡片不重渲染。
 */
export function UnfilledBadge({ id }: { id: string }) {
  const unfilled = useCanvasDocument((s) => isUnfilledInput(s.snapshot, id));
  return unfilled ? <Badge text="未填" tone="warn" /> : null;
}
