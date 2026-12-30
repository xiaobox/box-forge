import type { ModelInfo } from "../../../lib/types";
import type { CanvasModelCatalog, NodeDataMap, NodeType } from "../types";
import { imageSeriesData, videoSeriesData, voiceModelData } from "./generateOps";
import { imageModelOf } from "./modelCatalog";
import { defaultNodeData } from "./nodeRegistry";
import { hasTextVideo, usableTextModels } from "./textVideo";

/**
 * 新建生成节点时默认选的模型（D3）：目录里第一个有权使用、并且支持当前组合的那一项——文本节点取目录标了默认的
 * （它不在时取第一个），接了图片只选能看图的、接了视频只选能看视频的；图片节点按有无参考图取第一个能文生图 / 能改图的系列；视频节点取第一个
 * 带当前输入模式的系列；语音节点取第一个。得到的数据与在下拉里选同一项完全一样（共用 generateOps 的写入数据函数）。
 * 只返回与模型有关的字段，不碰素材、模式和提示词。目录或模型能力表还没取到、或没有合适的一项时返回 {}。
 */
export function defaultModelData<T extends NodeType>(
  type: T,
  data: Partial<NodeDataMap[T]>,
  catalog: CanvasModelCatalog | undefined,
  models: ReadonlyMap<string, ModelInfo>,
): Partial<NodeDataMap[T]> {
  if (!catalog || models.size === 0) return {};
  const result = pick(type, data, catalog, models);
  return (result ?? {}) as Partial<NodeDataMap[T]>;
}

function pick(
  type: NodeType,
  partial: Partial<NodeDataMap[NodeType]>,
  catalog: CanvasModelCatalog,
  models: ReadonlyMap<string, ModelInfo>,
): object | null {
  switch (type) {
    case "gen_text": {
      const data = { ...defaultNodeData("gen_text"), ...(partial as Partial<NodeDataMap["gen_text"]>) };
      const usable = usableTextModels(catalog, models, { vision: data.images.length > 0, video: hasTextVideo(data) });
      const model = usable.find((m) => m.default) ?? usable[0];
      return model ? { model_id: model.model_id } : null;
    }
    case "gen_image": {
      const data = { ...defaultNodeData("gen_image"), ...(partial as Partial<NodeDataMap["gen_image"]>) };
      const hasImages = data.images.length > 0;
      for (const series of catalog.image) {
        const modelId = imageModelOf(series, hasImages);
        const model = modelId ? models.get(modelId) : undefined;
        if (model) return imageSeriesData(data, series.id, model);
      }
      return null;
    }
    case "gen_video": {
      const data = { ...defaultNodeData("gen_video"), ...(partial as Partial<NodeDataMap["gen_video"]>) };
      const series = catalog.video.find((s) => s.modes.some((m) => m.mode === data.mode && models.has(m.model_id)));
      if (!series) return null;
      const { family_id, params } = videoSeriesData(data, series, models);
      return { family_id, params };
    }
    case "gen_voice": {
      const data = { ...defaultNodeData("gen_voice"), ...(partial as Partial<NodeDataMap["gen_voice"]>) };
      const model = catalog.voice.map((m) => models.get(m.model_id)).find((m): m is ModelInfo => m !== undefined);
      if (!model) return null;
      const { model_id, voice_id, style, params } = voiceModelData(data, model);
      return { model_id, voice_id, style, params };
    }
    default:
      return null;
  }
}
