import { Crosshair, Link2Off, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { IconButton } from "../../../../shared/components/forge";
import { Hint } from "../../components/Hint";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useFocusNode } from "../../hooks/useFocusNode";
import { connectedImageChoices } from "../../lib/attachRules";
import { NODE_SPECS } from "../../lib/nodeRegistry";
import { deleteElementsOps } from "../../lib/opBuilders";
import { unboundEdgeIds, unboundEdgeRows } from "../../lib/upstream";
import type { CanvasSnapshot } from "../../types";
import { useCanvasDocStore, useCanvasDocument } from "../../store/useCanvasDocument";

type Row = ReturnType<typeof unboundEdgeRows>[number];

const ONLY_RECONNECT = "这些连线没有接到任何位置，断开后重新连接才会用上";
const canPlace = (slots: string) =>
  `这些连线没有接到任何位置。图片可以在上面${slots}空位的「添加 → 已接入」里直接放进去，其余断开后重新连接才会用上`;

/**
 * 没接到位置的连线能从哪些空位的「添加 → 已接入」直接放进去（与那组候选同一口径）：「首帧」「尾帧」或「首帧 / 尾帧」，
 * 都没有为 null。返回基本值，别处写入不让黄条重渲染。
 */
function placeableSlots(snapshot: CanvasSnapshot, nodeId: string): string | null {
  const unbound = unboundEdgeIds(snapshot, nodeId);
  const slots = (["first", "last"] as const)
    .filter((slot) => connectedImageChoices(snapshot, nodeId, slot).some((choice) => unbound.includes(choice.edge)))
    .map((slot) => (slot === "first" ? "首帧" : "尾帧"));
  return slots.length > 0 ? slots.join(" / ") : null;
}

function UnboundRow({ edgeId, sourceId, label, readonly }: Row & { readonly: boolean }) {
  const store = useCanvasDocStore();
  const focusNode = useFocusNode();
  const type = useCanvasDocument((s) => s.snapshot.nodes[sourceId]?.type);
  if (!type) return null;
  const Icon = NODE_SPECS[type].icon;
  const disconnect = () => {
    const ops = deleteElementsOps(store.getState().snapshot, [], [edgeId]);
    if (ops.length > 0) store.getState().commit(ops, { label: "断开连线" });
  };
  return (
    <li data-unbound-source={sourceId} className="flex min-w-0 items-center gap-1.5 text-xs text-fg">
      <Icon size={12} strokeWidth={2} className="shrink-0 text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate" title={label}>
        {label}
      </span>
      <Hint label="在画布上选中这个上游节点">
        <IconButton size="sm" label={`在画布上定位「${label}」`} onClick={() => focusNode(sourceId)}>
          <Crosshair size={12} />
        </IconButton>
      </Hint>
      {!readonly && (
        <Hint label="断开这条连线（上游节点保留），再重新连一次">
          <IconButton size="sm" label={`断开「${label}」的连线`} onClick={disconnect}>
            <Link2Off size={12} />
          </IconButton>
        </Hint>
      )}
    </li>
  );
}

/**
 * 连进来却没接到任何位置的连线（文字不在拼接顺序里、图片 / 视频不在任何位置）：运行时不会用上，
 * 运行前检查把问题记在来源节点上（field = upstream）。这里按来源逐条列出（同名的加序号，与 @ 候选同一口径），
 * 断开后重新连接就会放进对应位置；「定位」在画布上选中来源节点（只读查看也能用）。
 * 其中的图片能从首帧 / 尾帧空位的「添加 → 已接入」直接放进去时，说明里按实际空着的位置指出这条近路（只读、模版编辑器里没有「添加」，不提）。
 */
export function UnboundEdges({ nodeId, readonly }: { nodeId: string; readonly: boolean }) {
  // 选择器返回序列化好的字符串（基本值）：别处写入不让这里重渲染
  const key = useCanvasDocument((s) => JSON.stringify(unboundEdgeRows(s.snapshot, nodeId)));
  const rows = useMemo(() => JSON.parse(key) as Row[], [key]);
  const { templateEdit = false } = useCanvasEditor();
  const locked = readonly || templateEdit;
  const slots = useCanvasDocument((s) => (locked ? null : placeableSlots(s.snapshot, nodeId)));
  if (rows.length === 0) return null;
  return (
    <div className="rounded-md border border-warning/40 bg-warning/10 p-2">
      <p className="flex items-center gap-1.5 text-xs text-fg">
        <TriangleAlert size={13} className="shrink-0 text-warning" aria-hidden />
        {slots ? canPlace(slots) : ONLY_RECONNECT}
      </p>
      <ul aria-label="没接到位置的连线" className="mt-1.5 space-y-0.5">
        {rows.map((row) => (
          <UnboundRow key={row.edgeId} {...row} readonly={readonly} />
        ))}
      </ul>
    </div>
  );
}
