import type { CanvasSnapshot } from "../types";
import { connectionProblem, outputMedia } from "./connectionRules";
import { connectionHint } from "./rejectionMessages";

export type ConnectionEndAction =
  | { kind: "none" }
  | { kind: "connect"; targetId: string }
  | { kind: "hint"; text: string }
  | { kind: "menu" };

/**
 * 拖线松手时没有正好落在能接的端口上：落在节点卡片上按同一套规则连或说原因；
 * 落在空白画布上弹「新建并连线」菜单；拖回自己或落在浮层上什么也不做（spec §9.3）。
 */
export function resolveConnectionEnd(
  snapshot: CanvasSnapshot,
  sourceId: string,
  drop: { nodeId: string | null; onPane: boolean },
): ConnectionEndAction {
  if (drop.nodeId === sourceId) return { kind: "none" };
  if (drop.nodeId) {
    const problem = connectionProblem(snapshot, sourceId, drop.nodeId);
    if (problem === null) return { kind: "connect", targetId: drop.nodeId };
    const source = snapshot.nodes[sourceId];
    const target = snapshot.nodes[drop.nodeId];
    return {
      kind: "hint",
      text: connectionHint(problem, { source: source?.name ?? "", target: target?.name ?? "", media: outputMedia(source) }),
    };
  }
  return drop.onPane ? { kind: "menu" } : { kind: "none" };
}
