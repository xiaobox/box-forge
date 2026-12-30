import type { ModelInfo } from "../../../lib/types";
import type {
  CanvasImageSeries,
  CanvasModelCatalog,
  CanvasVideoModeEntry,
  CanvasVideoSeries,
  GenVideoData,
  VideoMode,
} from "../types";
import { MODE_LABEL, type GenerateNode } from "./generateNodes";

/** 下拉里模式的排列顺序。 */
export const MODE_ORDER: readonly VideoMode[] = ["t2v", "first", "first_last", "reference", "edit"];

export type ResolvedNodeModel =
  | { status: "unset" }
  /** 目录里没有：下线了或没权限（前端分不清，具体原因看状态投影的 model_issue）。 */
  | { status: "unavailable" }
  | { status: "incompatible"; reason: string }
  | { status: "ok"; model: ModelInfo; mode?: CanvasVideoModeEntry };

/** 系列查找（第一部分 C3）：先按系列 id，再按系列里的具体模型 id（旧节点存的是具体模型、后来被登记进系列）。 */
export function findImageSeries(catalog: CanvasModelCatalog, familyId: string): CanvasImageSeries | undefined {
  return catalog.image.find((s) => s.id === familyId) ?? catalog.image.find((s) => s.t2i === familyId || s.edit === familyId);
}

export function findVideoSeries(catalog: CanvasModelCatalog, familyId: string): CanvasVideoSeries | undefined {
  return (
    catalog.video.find((s) => s.id === familyId) ??
    catalog.video.find((s) => s.modes.some((m) => m.model_id === familyId))
  );
}

/**
 * 节点当前模式在这个系列里实际用哪一条（D6）：系列里有这种模式就用它；「首帧」在只有首尾帧（尾帧可选）的
 * 系列里按首尾帧用；「首尾帧」而尾帧为空、系列只有首帧时按首帧用。都不成立返回 null（模式不被支持）。
 */
export function effectiveVideoMode(
  series: CanvasVideoSeries,
  data: Pick<GenVideoData, "mode" | "last">,
): CanvasVideoModeEntry | null {
  const exact = series.modes.find((m) => m.mode === data.mode);
  if (exact) return exact;
  if (data.mode === "first") {
    const firstLast = series.modes.find((m) => m.mode === "first_last" && !m.tail_required);
    if (firstLast) return firstLast;
  }
  if (data.mode === "first_last" && data.last === null) {
    const first = series.modes.find((m) => m.mode === "first");
    if (first) return first;
  }
  return null;
}

/** 图片系列按有无参考图实际用哪个具体模型：有参考图用改图版本，没有用文生图版本；系列里没有对应版本为 null。 */
export function imageModelOf(series: CanvasImageSeries, hasImages: boolean): string | null {
  return hasImages ? series.edit : series.t2i;
}

/** 文本 / 图片节点里的图片张数（连线 + 本机附件）。 */
export function imageCount(node: GenerateNode): number {
  if (node.type === "gen_text" || node.type === "gen_image") return node.data.images.length;
  return 0;
}

/** 节点现在会用哪个具体模型（图片按有无参考图、视频按模式）；界面据此渲染参数与槽位。 */
export function resolveNodeModel(
  node: GenerateNode,
  catalog: CanvasModelCatalog | undefined,
  models: ReadonlyMap<string, ModelInfo>,
): ResolvedNodeModel {
  if (!catalog) return { status: "unavailable" };
  const withModel = (modelId: string, mode?: CanvasVideoModeEntry): ResolvedNodeModel => {
    const model = models.get(modelId);
    return model ? { status: "ok", model, ...(mode ? { mode } : {}) } : { status: "unavailable" };
  };
  switch (node.type) {
    case "gen_text": {
      const id = node.data.model_id;
      if (!id) return { status: "unset" };
      const entry = catalog.text.find((m) => m.model_id === id);
      if (!entry) return { status: "unavailable" };
      if (node.data.images.length > 0 && !entry.vision) {
        return { status: "incompatible", reason: "这个模型不能看图，请换一个能看图的模型或移除图片" };
      }
      if (node.data.ref_video != null && !entry.video) {
        return { status: "incompatible", reason: "这个模型不能看视频，请换一个能看视频的模型或移除视频" };
      }
      return withModel(id);
    }
    case "gen_voice": {
      const id = node.data.model_id;
      if (!id) return { status: "unset" };
      return catalog.voice.some((m) => m.model_id === id) ? withModel(id) : { status: "unavailable" };
    }
    case "gen_image": {
      const family = node.data.family_id;
      if (!family) return { status: "unset" };
      const series = findImageSeries(catalog, family);
      if (!series) return { status: "unavailable" };
      const hasImages = node.data.images.length > 0;
      const id = imageModelOf(series, hasImages);
      if (!id) {
        return {
          status: "incompatible",
          // 系列里缺带参考图 / 不带参考图的版本，可能是模型本来没有，也可能是你无权用那一个——不说死是哪种
          reason: hasImages
            ? "这个模型现在不能带参考图使用，请换一个模型或移除图片"
            : "这个模型现在需要参考图才能用，请接入图片或换一个模型",
        };
      }
      return withModel(id);
    }
    case "gen_video": {
      const family = node.data.family_id;
      if (!family) return { status: "unset" };
      const series = findVideoSeries(catalog, family);
      if (!series) return { status: "unavailable" };
      const mode = effectiveVideoMode(series, node.data);
      if (!mode) {
        return { status: "incompatible", reason: `当前模型不支持「${MODE_LABEL[node.data.mode]}」，请切换输入模式` };
      }
      return withModel(mode.model_id, mode);
    }
  }
}

/**
 * 卡片上显示的模型名（A-11）：文本、语音按模型名，图片按系列名，视频是「系列名 · 输入模式」（按节点上选的模式说）。
 * 没选模型、目录还没取到、目录里找不到（下线或无权）时为空：卡片不显示模型名，也不露原始编号。
 */
export function cardModelName(node: GenerateNode, catalog: CanvasModelCatalog | undefined): string | null {
  if (!catalog) return null;
  switch (node.type) {
    case "gen_text": {
      const id = node.data.model_id;
      return (id && catalog.text.find((m) => m.model_id === id)?.name) || null;
    }
    case "gen_voice": {
      const id = node.data.model_id;
      return (id && catalog.voice.find((m) => m.model_id === id)?.name) || null;
    }
    case "gen_image": {
      const family = node.data.family_id;
      return (family && findImageSeries(catalog, family)?.name) || null;
    }
    case "gen_video": {
      const family = node.data.family_id;
      const series = family ? findVideoSeries(catalog, family) : undefined;
      return series ? `${series.name} · ${MODE_LABEL[node.data.mode]}` : null;
    }
  }
}

/**
 * 具体模型在画布模型目录里叫什么：文本 / 语音按模型名，图片 / 视频按系列名（作品详情不露原始编号）。
 * 目录只含当前用户有权用、未下线的，找不到时为空。与 cardModelName 不同：这里从作品的具体模型 id 找，那里从节点的系列 id 找。
 */
export function catalogModelName(catalog: CanvasModelCatalog, modelId: string): string | null {
  const text = catalog.text.find((model) => model.model_id === modelId);
  if (text) return text.name;
  const series = findImageSeries(catalog, modelId) ?? findVideoSeries(catalog, modelId);
  if (series) return series.name;
  return catalog.voice.find((model) => model.model_id === modelId)?.name ?? null;
}

/**
 * 作品详情里显示的模型名，按顺序找：① 画布目录的系列名 / 模型名；② /models 能力表的显示名（覆盖画布目录之外的作品，
 * 如从「我的作品」拿来的数字人作品）；③ 两边都找不到为 null（详情写不判定原因的说法，不露原始编号）。
 * 两边都还没取到（目录没到、能力表也是空的）为 undefined，不写模型——不把「取不到」说成「用不了」。
 */
export function workModelName(
  catalog: CanvasModelCatalog | undefined,
  models: ReadonlyMap<string, ModelInfo>,
  modelId: string,
): string | null | undefined {
  const name = (catalog ? catalogModelName(catalog, modelId) : null) ?? models.get(modelId)?.display_name ?? null;
  if (name !== null) return name;
  return catalog !== undefined || models.size > 0 ? null : undefined;
}
