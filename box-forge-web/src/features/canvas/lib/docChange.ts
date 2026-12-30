import type { CanvasSnapshot } from "../types";

/**
 * 已确认的画布文档变了，运行状态（「需要重新生成」、产出）要不要重读（第 3 批 C22）：只看会影响指纹的部分——
 * 节点增删、节点的类型与 data、连线增删与端点。挪位置、改尺寸、改名不影响：节点名不参与指纹（spec §7.9），
 * 虽然上游文本以「节点名：内容」进模型输入，但不改变「要不要重新生成」（审查 S-8）。
 * canvasOps 只复制改到的那条路径，没改到的 data / 连线对象引用不变，按引用比较即可；整份重读换进来的文档
 * 引用全变，算「影响」（多读一次无妨）。
 */
export function affectsRunState(prev: CanvasSnapshot, next: CanvasSnapshot): boolean {
  if (prev === next) return false;
  if (prev.edges !== next.edges) {
    const ids = Object.keys(next.edges);
    if (ids.length !== Object.keys(prev.edges).length) return true;
    if (ids.some((id) => prev.edges[id] !== next.edges[id])) return true;
  }
  if (prev.nodes === next.nodes) return false;
  const ids = Object.keys(next.nodes);
  if (ids.length !== Object.keys(prev.nodes).length) return true;
  return ids.some((id) => {
    const before = prev.nodes[id];
    const now = next.nodes[id];
    return !before || before.type !== now.type || before.data !== now.data;
  });
}

/**
 * 预检要不要重查：在 affectsRunState 之外还看节点名——问题说明里带名字（如「「卖点」还没有内容」），改名后要换掉旧名。
 * 调用方已算过 affectsRunState 就传进来，不再算一遍。
 */
export function affectsPreview(
  prev: CanvasSnapshot,
  next: CanvasSnapshot,
  runStateChanged: boolean = affectsRunState(prev, next),
): boolean {
  if (runStateChanged) return true;
  if (prev.nodes === next.nodes) return false;
  return Object.keys(next.nodes).some((id) => prev.nodes[id]?.name !== next.nodes[id].name);
}
