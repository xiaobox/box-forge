import { jsonEqual } from "../../lib/canvasOps";
import { isGenerateNode, modelOf } from "../../lib/generateNodes";
import type {
  CanvasDoc,
  CanvasNodeState,
  CanvasOpsBody,
  CanvasOpsResult,
  CanvasSnapshot,
  CanvasState,
  CanvasTemplateDetail,
} from "../../types";
import { TEMPLATE_PREVIEW_MAX_NODES, templatePreviewDoc } from "../templatePreview";

/** 编辑器的画布 id 不在服务端：按模版与版本分开（保存后换一份，旧缓存不串）。 */
export function templateEditCanvasId(detail: Pick<CanvasTemplateDetail, "id" | "version">): string {
  return `template-edit:${detail.id}:${detail.version}`;
}

/** 编辑器的可写文档：内容就是模版文档，没有业务项目；不提交、不订阅推送。 */
export function templateEditDoc(detail: CanvasTemplateDetail): CanvasDoc {
  return {
    ...templatePreviewDoc(detail),
    id: templateEditCanvasId(detail),
    readonly: false,
    // 与后端保存校验用的 settings.canvas_max_nodes 默认同为 200；两边若改成不同，这里会放行、保存时被拒（too_many_nodes）
    max_nodes: TEMPLATE_PREVIEW_MAX_NODES,
  };
}

/** 本地文档仓库的「提交」（C54）：不发请求，原样当作已收下——撤销 / 重做照常可用，保存时整份发出。 */
export function localPostOps(_canvasId: string, body: CanvasOpsBody): Promise<CanvasOpsResult> {
  return Promise.resolve({ seq: body.base_seq + 1, applied: body.ops, rejected: [], duplicate: false });
}

/**
 * 编辑器里卡片与浮层读的运行状态：生成节点有示例、没被移除、类型没变 → 显示这一个示例结果，其余「还没有生成过」；
 * 模型问题只在类型与所选模型都没变时沿用详情里的（按编辑人算），换过模型就不再显示（下拉里只有编辑人能用的）。
 */
export function templateEditState(
  detail: CanvasTemplateDetail,
  snapshot: CanvasSnapshot,
  removed: ReadonlySet<string>,
): CanvasState {
  const nodes: Record<string, CanvasNodeState> = {};
  for (const [id, node] of Object.entries(snapshot.nodes)) {
    if (!isGenerateNode(node)) continue;
    const original = detail.snapshot.nodes[id];
    const sameType = original !== undefined && original.type === node.type;
    const sameModel = sameType && isGenerateNode(original) && modelOf(original) === modelOf(node);
    const example = sameType && !removed.has(id) ? detail.examples[id] : undefined;
    nodes[id] = {
      status: example ? "succeeded" : "idle",
      node_run_id: null,
      attempt: null,
      generation_id: null,
      started_at: null,
      output_asset_ids: example ? [example.asset_id] : [],
      output_media: example?.media ?? null,
      error: null,
      stale: false,
      output_missing: false,
      model_issue: sameModel ? (detail.model_issues[id] ?? null) : null,
      run_id: null,
    };
  }
  return { active_run: null, nodes };
}

/** 有没有未保存的修改：文档内容、名称（去首尾空白）、移除的示例结果。 */
export function templateDirty(
  detail: CanvasTemplateDetail,
  snapshot: CanvasSnapshot,
  title: string,
  removed: ReadonlySet<string>,
): boolean {
  return removed.size > 0 || title.trim() !== detail.title || !jsonEqual(snapshot, detail.snapshot);
}
