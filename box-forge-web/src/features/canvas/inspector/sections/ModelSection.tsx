import { useCallback, useState, type ReactNode } from "react";
import type { ModelInfo } from "../../../../lib/types";
import { Alert } from "../../../../shared/components/forge/Alert";
import { ModelSelector } from "../../../../shared/components/forge/ModelSelector";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useCanvasModels } from "../../hooks/useCanvasModels";
import { useNodeState } from "../../hooks/useCanvasState";
import { outputMedia } from "../../lib/connectionRules";
import type { GenerateNode } from "../../lib/generateNodes";
import {
  setImageSeriesOps,
  setTextModelOps,
  setVideoModeOps,
  setVideoSeriesOps,
  setVoiceModelOps,
} from "../../lib/generateOps";
import {
  effectiveVideoMode,
  findImageSeries,
  findVideoSeries,
  imageModelOf,
  MODE_ORDER,
  resolveNodeModel,
} from "../../lib/modelCatalog";
import { modelNotice } from "../../lib/nodeStatus";
import { hasTextVideo, usableTextModels } from "../../lib/textVideo";
import { useAssetPreviewMap } from "../../nodes/assetPreviewsContext";
import { useCanvasDocStore } from "../../store/useCanvasDocument";
import type { CanvasImageSeries, CanvasOp, GenVideoData, Media, Ref } from "../../types";
import { ModeSelect } from "./ModeSelect";
import { ImageParamsEditor, VideoParamsEditor, VoiceParamsEditor } from "./ParamsEditors";
import { SeriesSelect } from "./SeriesSelect";

/** 浮层第三段「模型与参数」（spec §6.3 / §6.4）。只读时整段不可操作。 */
export function ModelSection({ nodeId, node, readonly }: { nodeId: string; node: GenerateNode; readonly: boolean }) {
  const { canvasId } = useCanvasEditor();
  const store = useCanvasDocStore();
  const previews = useAssetPreviewMap();
  const { catalog, models, isLoading, isError } = useCanvasModels();
  const issue = useNodeState(canvasId, nodeId)?.model_issue ?? null;
  // 被拦下的那次换模式（spec §6.3）：说明只描述这一次尝试。节点有任何写入（处理素材、换系列、改参数）或再打开模式下拉就清掉，
  // 用户放弃切换后不会一直挂着一句叫人去删素材的话
  const [blocked, setBlocked] = useState<{ data: GenVideoData; message: string } | null>(null);
  const mediaOf = (ref: Ref): Media | null => {
    if ("asset" in ref) return previews.get(ref.asset)?.media ?? null;
    const snapshot = store.getState().snapshot;
    const edge = snapshot.edges[ref.edge];
    return edge ? outputMedia(snapshot.nodes[edge.source]) : null;
  };
  // 写入按路径复制：这个节点的 data 换了引用，就是有了新的写入
  if (blocked && (node.type !== "gen_video" || node.data !== blocked.data)) setBlocked(null);
  // 下拉在浮层靠下时说明会落到可视区外：出现那一刻滚到看得见
  const revealBlocked = useCallback((el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest" }), []);

  if (isLoading) return <p className="text-xs text-fg-subtle">正在读取可用的模型…</p>;
  if (isError || !catalog) return <Alert variant="warning">模型列表没有取到，请稍后刷新再试</Alert>;

  const commit = (ops: CanvasOp[], label: string) => {
    if (ops.length > 0) store.getState().commit(ops, { label });
  };
  const resolved = resolveNodeModel(node, catalog, models);
  const notice = modelNotice(resolved, issue);
  const pick = (ids: string[]) => ids.flatMap((id) => (models.get(id) ? [models.get(id) as ModelInfo] : []));

  let picker: ReactNode;
  let params: ReactNode = null;
  if (node.type === "gen_text") {
    // 连入了图片只列能看图的模型（spec §4.2 A1），连入了视频只列能看视频的（spec 2026-10-12 §6.4）；
    // 当前模型不合适时下拉显示「选择模型」，原因见下方提示
    const usable = usableTextModels(catalog, models, { vision: node.data.images.length > 0, video: hasTextVideo(node.data) });
    picker = (
      <ModelSelector
        variant="compact"
        kind="text_generation"
        models={pick(usable.map((m) => m.model_id))}
        value={node.data.model_id ?? ""}
        onChange={(id) => commit(setTextModelOps(nodeId, id), "更换模型")}
      />
    );
  } else if (node.type === "gen_voice") {
    picker = (
      <ModelSelector
        variant="compact"
        kind="text_to_speech"
        models={pick(catalog.voice.map((m) => m.model_id))}
        value={node.data.model_id ?? ""}
        onChange={(id) => {
          const model = models.get(id);
          if (model) commit(setVoiceModelOps(nodeId, node.data, model), "更换模型");
        }}
      />
    );
    if (resolved.status === "ok") params = <VoiceParamsEditor nodeId={nodeId} data={node.data} model={resolved.model} />;
  } else if (node.type === "gen_image") {
    // 存的可能是系列 id，也可能是旧节点的具体模型 id：先解析成系列再标当前项
    const imageSeries = node.data.family_id ? findImageSeries(catalog, node.data.family_id) : undefined;
    // D2：有参考图只列能改图的系列，没有只列能文生图的；已选的系列后来不兼容时下拉仍显示它，原因见下方提示
    const hasImages = node.data.images.length > 0;
    const asOption = (s: CanvasImageSeries) => ({ id: s.id, name: s.name, iconModelId: s.t2i ?? s.edit });
    picker = (
      <SeriesSelect
        value={imageSeries?.id ?? node.data.family_id}
        options={catalog.image.filter((s) => imageModelOf(s, hasImages) !== null).map(asOption)}
        current={imageSeries ? asOption(imageSeries) : undefined}
        onChange={(id) => {
          const series = catalog.image.find((s) => s.id === id);
          const modelId = series ? imageModelOf(series, hasImages) : null;
          commit(setImageSeriesOps(nodeId, node.data, id, modelId ? models.get(modelId) : undefined), "更换模型");
        }}
      />
    );
    if (resolved.status === "ok") params = <ImageParamsEditor nodeId={nodeId} data={node.data} model={resolved.model} />;
  } else {
    const data = node.data;
    const series = data.family_id ? findVideoSeries(catalog, data.family_id) : undefined;
    const entry = series ? effectiveVideoMode(series, data) : null;
    picker = (
      <>
        <SeriesSelect
          value={series?.id ?? data.family_id}
          options={catalog.video.map((s) => ({ id: s.id, name: s.name, iconModelId: s.modes[0]?.model_id ?? null }))}
          onChange={(id) => {
            const next = catalog.video.find((s) => s.id === id);
            if (next) commit(setVideoSeriesOps(nodeId, data, next, models), "更换模型");
          }}
        />
        <div data-inspector-field="mode">
          <ModeSelect
            value={entry?.mode ?? data.mode}
            modes={series ? MODE_ORDER.filter((mode) => series.modes.some((m) => m.mode === mode)) : MODE_ORDER}
            supported={!series || entry !== null}
            onOpen={() => setBlocked(null)}
            onChange={(mode) => {
              // 点的时候从 store 取最新的 data（打开下拉期间可能有别处写入）
              const current = store.getState().snapshot.nodes[nodeId];
              if (current?.type !== "gen_video") return;
              const result = setVideoModeOps(nodeId, current.data, mode, mediaOf);
              if ("blocked" in result) {
                setBlocked({ data: current.data, message: result.blocked });
                return;
              }
              commit(result.ops, "切换输入模式");
            }}
          />
          {blocked && (
            <p ref={revealBlocked} role="alert" className="mt-1 text-2xs text-error">
              {blocked.message}
            </p>
          )}
        </div>
      </>
    );
    if (resolved.status === "ok") params = <VideoParamsEditor nodeId={nodeId} data={data} model={resolved.model} />;
  }

  return (
    <fieldset disabled={readonly} className="m-0 min-w-0 space-y-3 border-0 p-0">
      <legend className="sr-only">模型与参数</legend>
      <div data-inspector-field="model" className="space-y-2">
        {picker}
      </div>
      {notice && <Alert variant="warning">{notice}</Alert>}
      {params}
    </fieldset>
  );
}
