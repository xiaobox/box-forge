import { isGenerateNode } from "../lib/generateNodes";
import type { CanvasDoc, CanvasNodeState, CanvasSnapshot, CanvasState, CanvasTemplateDetail } from "../types";

/** 预览里不会加节点，上限只是给编辑器上下文一个值（与单张画布上限同值）。 */
export const TEMPLATE_PREVIEW_MAX_NODES = 200;

/** 模版预览的只读画布不在服务端：编辑器的几层缓存按这个假的画布 id 分开（带版本：模版刚更新过时换一份）。 */
export function templatePreviewCanvasId(detail: Pick<CanvasTemplateDetail, "id" | "version">): string {
  return `template-preview:${detail.id}:${detail.version}`;
}

/** 给编辑器画布层的只读文档：内容就是模版快照，没有业务项目；不提交、不订阅推送。 */
export function templatePreviewDoc(detail: CanvasTemplateDetail): CanvasDoc {
  return {
    id: templatePreviewCanvasId(detail),
    title: detail.title,
    pinned: false,
    project_id: null,
    project_name: null,
    project_color: null,
    project_icon_url: null,
    created_at: detail.updated_at,
    updated_at: detail.updated_at,
    thumbnail: null,
    seq: 0,
    schema_version: 1,
    snapshot: detail.snapshot,
    owner: { id: detail.owner?.id ?? "", name: detail.owner?.name ?? "系统模版" },
    readonly: true,
    max_nodes: TEMPLATE_PREVIEW_MAX_NODES,
  };
}

/**
 * 预览里卡片与浮层读的运行状态（spec §6.3）：有示例的生成节点显示这一个示例结果，其余「还没有生成过」；
 * 模型问题按查看者（详情的 model_issues）。不是真的运行记录：没有批次、没有生成 id。
 */
export function templatePreviewState(detail: CanvasTemplateDetail): CanvasState {
  const nodes: Record<string, CanvasNodeState> = {};
  for (const [id, node] of Object.entries(detail.snapshot.nodes)) {
    if (!isGenerateNode(node)) continue;
    const example = detail.examples[id];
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
      model_issue: detail.model_issues[id] ?? null,
      run_id: null,
    };
  }
  return { active_run: null, nodes };
}

/** 预览弹窗从哪里打开（说明文字跟着变）：首页新建、空白画布应用、管理中心只看（第 4 批 4b）。 */
export type TemplatePreviewMode = "new" | "apply" | "view";

export const TEMPLATE_PREVIEW_SOURCE_NOTE: Readonly<Record<TemplatePreviewMode, string>> = {
  new: "通过模版新建会带上模型、提示词、流程和输入素材；示例生成结果仅供预览，需要重新运行",
  apply: "应用模版会带上模型、提示词、流程和输入素材；示例生成结果仅供预览，需要重新运行",
  view: "示例素材和结果来自作者发布时",
};

/** 内置示例的说明（spec 2026-10-07 §9）：示例素材和结果是演示用的，不是作者发布时的。 */
export const TEMPLATE_PREVIEW_EXAMPLE_NOTE: Readonly<Record<TemplatePreviewMode, string>> = {
  new: "这是内置示例；通过模版新建会带上输入素材，示例生成结果仅供演示，需要重新运行",
  apply: "这是内置示例；应用后会带上输入素材，示例生成结果仅供演示，需要重新运行",
  view: "这是内置示例，示例素材和结果只作演示",
};

/** 预览说明：示例换成内置示例的说法；不知道是不是示例时按普通模版。 */
export function templatePreviewSourceNote(template: { is_example: boolean } | undefined, mode: TemplatePreviewMode): string {
  return template?.is_example ? TEMPLATE_PREVIEW_EXAMPLE_NOTE[mode] : TEMPLATE_PREVIEW_SOURCE_NOTE[mode];
}

export interface TemplateFlowCounts {
  nodes: number;
  edges: number;
  notes: number;
}

/** 预览头部的计数：便签只是说明、不参与流程，单独数，不算节点（与后端 count_flow_nodes 同一口径）。 */
export function templateFlowCounts(snapshot: CanvasSnapshot): TemplateFlowCounts {
  const all = Object.values(snapshot.nodes);
  const notes = all.filter((node) => node.type === "note").length;
  return { nodes: all.length - notes, edges: Object.keys(snapshot.edges).length, notes };
}

export const TEMPLATE_PREVIEW_MODEL_AFTER: Readonly<Record<TemplatePreviewMode, string>> = {
  new: "新建后需要换模型",
  apply: "应用后需要换模型",
  view: "用这个模版时需要换模型",
};
