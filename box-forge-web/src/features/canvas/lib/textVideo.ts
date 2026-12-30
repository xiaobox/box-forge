import type { ModelInfo } from "../../../lib/types";
import type { CanvasModelCatalog, CanvasNode, CanvasOp, CanvasTextModel, GenTextData } from "../types";
import { setTextModelOps } from "./generateOps";

/** 文本生成节点上有没有视频（连线或本机附件）。键不在与 null 都算没有（spec 2026-10-12 §4.1）。 */
export function hasTextVideo(data: GenTextData): boolean {
  return data.ref_video != null;
}

/** 这个人现在能用、且撑得住这份输入的文本模型：接了视频要能看视频，接了图片要能看图。按目录顺序。 */
export function usableTextModels(
  catalog: CanvasModelCatalog,
  models: ReadonlyMap<string, ModelInfo>,
  needs: { vision: boolean; video: boolean },
): CanvasTextModel[] {
  return catalog.text.filter((m) => models.has(m.model_id) && (!needs.vision || m.vision) && (!needs.video || m.video === true));
}

export interface VideoModelSwitch {
  ops: CanvasOp[];
  /** 画布上提示的一句话。 */
  hint: string;
}

/**
 * 给文本生成节点接入视频时要不要顺手换模型（spec 2026-10-12 K-V7）：当前模型不能看视频（或还没选），且有能看视频
 * （节点接了图片则还要能看图）的可用模型时，换成它，与接入视频放在同一次写入里（一步撤销）。
 * 不用换、没得换、不是文本生成节点都返回 null——没得换时由模型区的提示与运行前检查说明。
 */
export function videoModelSwitch(
  nodeId: string,
  node: CanvasNode | undefined,
  catalog: CanvasModelCatalog | undefined,
  models: ReadonlyMap<string, ModelInfo>,
): VideoModelSwitch | null {
  if (!catalog || node?.type !== "gen_text") return null;
  const current = catalog.text.find((m) => m.model_id === node.data.model_id);
  if (current?.video) return null;
  const usable = usableTextModels(catalog, models, { vision: node.data.images.length > 0, video: true });
  const next = usable.find((m) => m.default) ?? usable[0];
  if (!next) return null;
  return { ops: setTextModelOps(nodeId, next.model_id), hint: `已换成能看视频的「${next.name}」` };
}
