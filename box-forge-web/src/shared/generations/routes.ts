import type { Generation } from "../../lib/types";

export function isGenerationInFlight(generation: Pick<Generation, "status">): boolean {
  return generation.status === "queued" || generation.status === "running";
}

/** 画布节点运行的跳转页：换成画布与节点后进 /canvas/{id}?node=…（D8）。 */
export function canvasNodeRunPath(nodeRunId: string): string {
  return `/canvas/node-runs/${encodeURIComponent(nodeRunId)}`;
}

/** 作品来源「在画布中打开」：画布编辑页并定位到节点（第 2 批 ?node= 深链）。 */
export function canvasNodePath(canvasId: string, nodeId: string): string {
  return `/canvas/${encodeURIComponent(canvasId)}?node=${encodeURIComponent(nodeId)}`;
}

/** 管理员只读查看他人画布（第 4 批 4b，C53）：管理中心下的只读页，不经过 /canvas/*。 */
export function adminCanvasPath(canvasId: string): string {
  return `/admin/canvases/${encodeURIComponent(canvasId)}`;
}

/** 作品来源「在画布中查看（只读）」：只读页并定位到节点。 */
export function adminCanvasNodePath(canvasId: string, nodeId: string): string {
  return `${adminCanvasPath(canvasId)}?node=${encodeURIComponent(nodeId)}`;
}

/** 成员作品页的「画布」页签（只读页的「返回 XX 的作品页」，计划 D46）。 */
export function adminUserCanvasesPath(userId: string): string {
  return `/admin/usage/users/${encodeURIComponent(userId)}?view=canvases`;
}

export const ADMIN_CANVAS_TEMPLATES_PATH = "/admin/features/canvas/templates";

/** 模版编辑器；从管理中心进入时带来源，「取消」回管理中心。 */
export function templateEditPath(templateId: string, from: "library" | "admin" = "library"): string {
  const base = `/canvas-templates/${encodeURIComponent(templateId)}/edit`;
  return from === "admin" ? `${base}?from=admin` : base;
}

export function generationProgressPath(
  generation: Pick<Generation, "id" | "kind"> & { canvas_node_run_id?: string | null },
): string {
  // 来自画布的生成：回到画布里那个节点（文本只能在画布里产生）
  if (generation.canvas_node_run_id) return canvasNodeRunPath(generation.canvas_node_run_id);
  // 文本没有生成页：不来自画布的（历史数据）回作品库
  if (generation.kind === "text_generation") return "/library";
  const route =
    generation.kind === "text_to_image"
      ? "/t2i"
      : generation.kind === "digital_human"
        ? "/avatar"
        : generation.kind === "text_to_speech"
          ? "/tts"
          : "/t2v";
  return `${route}?g=${encodeURIComponent(generation.id)}`;
}

/** 各类生成的中文标题（视频含 i2v）。顶栏火焰弹层与炉台异类炉位共用。 */
export function generationKindLabel(kind: Generation["kind"]): string {
  if (kind === "text_to_image") return "图片生成";
  if (kind === "digital_human") return "数字人合成";
  if (kind === "text_to_speech") return "语音生成";
  if (kind === "text_generation") return "文本生成";
  return "视频生成";
}

/** 用户作品页「画布」页签的卡片进只读页时带的路由状态：只读页的「返回」据此走后退（D46）。 */
export const ADMIN_CANVAS_FROM_WORKS = { fromWorks: true } as const;

/** 使用统计「查看作品」进作品页时带的路由状态：作品页的「使用统计」只在带着它时后退（D46 / 前端终审 A I-1）。 */
export const ADMIN_WORKS_FROM_USAGE = { fromUsage: true } as const;

/** 作品页是不是从使用统计点进来的。 */
export function cameFromUsage(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { fromUsage?: unknown }).fromUsage === true;
}

/** 只读页是不是从作品页「画布」页签点进来的。 */
export function cameFromWorks(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { fromWorks?: unknown }).fromWorks === true;
}
