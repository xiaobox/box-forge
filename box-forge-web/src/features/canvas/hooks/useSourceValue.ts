import { useAssetText } from "../../library/hooks/useAssetText";
import { outputMedia } from "../lib/connectionRules";
import { useAssetPreview } from "../nodes/assetPreviewsContext";
import { useExternalAssetSource } from "../nodes/externalAssetSource";
import { useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasNode, Media, Ref } from "../types";
import { useNodeState } from "./useCanvasState";

/** 上游节点当前的产出素材：上传 / 资源库取选中的素材；生成节点取最近一次可用结果的第一件（第一部分 C7）。 */
export function useSourceAsset(canvasId: string, sourceId: string | null, source: CanvasNode | null): string | null {
  const state = useNodeState(canvasId, sourceId ?? "");
  if (!source) return null;
  if (source.type === "upload" || source.type === "library") return source.data.asset_id;
  return state?.output_asset_ids[0] ?? null;
}

/**
 * 素材引用指向的素材：本机附件就是它；上游连线取来源节点的产出。只订阅这条连线的来源 id 与来源节点——
 * 写入按路径复制，别处的改动不换这两个值的引用，缩略图不会跟着任何一次写入重渲染。
 */
export function useRefAsset(canvasId: string, ref: Ref): string | null {
  const sourceId = useCanvasDocument((s) => ("edge" in ref ? (s.snapshot.edges[ref.edge]?.source ?? null) : null));
  const source = useCanvasDocument((s) => (sourceId ? (s.snapshot.nodes[sourceId] ?? null) : null));
  const upstream = useSourceAsset(canvasId, sourceId, source);
  return "asset" in ref ? ref.asset : upstream;
}

/**
 * 上游文字的实际内容（spec §6.1）：固定文字、选中的选项直接取；文本作品（资源库里的、上游文本生成的结果）
 * 先用摘录，full 时取全文。
 */
export function useSourceText(
  canvasId: string,
  sourceId: string,
  source: CanvasNode,
  full = false,
): { text: string | null; pending: boolean } {
  const assetId = useSourceAsset(canvasId, sourceId, source);
  const textAsset = (source.type === "library" || source.type === "gen_text") && outputMedia(source) === "text" ? assetId : null;
  const preview = useAssetPreview(textAsset);
  // 模版预览：示例不在作品表里，全文走外部来源给的读法（C48）
  const external = useExternalAssetSource();
  const whole = useAssetText(
    textAsset ?? "",
    full && textAsset !== null,
    external && textAsset ? external.textSource(textAsset) : null,
  );
  if (source.type === "text") return { text: source.data.text || null, pending: false };
  if (source.type === "dropdown") return { text: source.data.selected, pending: false };
  if (!textAsset) return { text: null, pending: false };
  // useAssetText 返回的是 AssetText 对象（{text, char_count, truncated}），全文在 .text
  const text = (full ? whole.data?.text : undefined) ?? preview?.text_excerpt ?? null;
  return { text, pending: full ? whole.isPending : preview === undefined };
}

/** 素材引用是什么媒体：上游连线看来源节点的输出；本机附件看预览（还没取到时为空）。选择器只返回基本值。 */
export function useRefMedia(ref: Ref): Media | null {
  const preview = useAssetPreview("asset" in ref ? ref.asset : null);
  const upstream = useCanvasDocument((s) => {
    if (!("edge" in ref)) return null;
    const edge = s.snapshot.edges[ref.edge];
    return edge ? outputMedia(s.snapshot.nodes[edge.source]) : null;
  });
  return "asset" in ref ? (preview?.media ?? null) : upstream;
}

/** 素材引用的来源说明：上游节点名 / 本机附件（选择器返回字符串，别处写入不重渲染）。 */
export function useRefOrigin(ref: Ref): string {
  return useCanvasDocument((s) => {
    if (!("edge" in ref)) return "本机附件";
    const sourceId = s.snapshot.edges[ref.edge]?.source;
    return (sourceId ? s.snapshot.nodes[sourceId]?.name : undefined) ?? "上游";
  });
}
