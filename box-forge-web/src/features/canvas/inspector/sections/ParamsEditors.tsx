import { useMemo, useState } from "react";
import type { ModelInfo } from "../../../../lib/types";
import { ImageParams, VideoParams, VoiceParams } from "../../../../shared/generation-params";
import type { ImageParamsValue, VideoParamsValue, VoiceParamsValue } from "../../../../shared/generation-params";
import { jsonEqual } from "../../lib/canvasOps";
import { videoHasBoundVideo } from "../../lib/generateOps";
import {
  imageParamsOf,
  imageValueOf,
  paramsDiffOps,
  videoParamsOf,
  videoValueOf,
  voiceDataOf,
  voiceDataOps,
  voiceValueOf,
} from "../../lib/paramsBridge";
import { useCanvasDocStore } from "../../store/useCanvasDocument";
import type { GenImageData, GenVideoData, GenVoiceData } from "../../types";
import { useParamsDraft } from "../useParamsDraft";

const LABEL = "修改参数";

const imageTyping = (a: ImageParamsValue, b: ImageParamsValue, model: ModelInfo) => {
  const { size: aSize, negative_prompt: aNegative, ...aRest } = a.params;
  const { size: bSize, negative_prompt: bNegative, ...bRest } = b.params;
  return jsonEqual(aRest, bRest) && (a.seed !== b.seed || aNegative !== bNegative || (aSize !== bSize && !model.supported_params.size?.includes(bSize)));
};

function videoTyping(a: VideoParamsValue, b: VideoParamsValue): boolean {
  if (!jsonEqual(a.params, b.params) || a.multiShot.enabled !== b.multiShot.enabled) return false;
  if (a.multiShot.shots.length !== b.multiShot.shots.length) return false;
  return (
    a.seed !== b.seed ||
    a.negativePrompt !== b.negativePrompt ||
    a.multiShot.shots.some((shot, i) => shot.prompt !== b.multiShot.shots[i].prompt || shot.duration !== b.multiShot.shots[i].duration)
  );
}

/** 声音要求的文字描述按打字处理；语速滑杆拖动时每一格都会变，也按打字处理（松手停顿后存一步，不是一格一步）。 */
const voiceTyping = (a: VoiceParamsValue, b: VoiceParamsValue) =>
  a.params.emo_text !== b.params.emo_text || a.params.speed !== b.params.speed;

/** 两个值只差「多镜头面板展开没有」。 */
function onlyPanelToggled(a: VideoParamsValue, b: VideoParamsValue): boolean {
  return a.multiShot.show !== b.multiShot.show && jsonEqual({ ...a, multiShot: { ...a.multiShot, show: b.multiShot.show } }, b);
}

interface Props<D> {
  nodeId: string;
  data: D;
  model: ModelInfo;
}

export function ImageParamsEditor({ nodeId, data, model }: Props<GenImageData>) {
  const store = useCanvasDocStore();
  const value = useMemo(() => imageValueOf(model, data.params), [model, data.params]);
  const draft = useParamsDraft(
    value,
    (next) => {
      const ops = paramsDiffOps(nodeId, data.params, { ...data.params, ...imageParamsOf(model, next) });
      if (ops.length > 0) store.getState().commit(ops, { label: LABEL });
    },
    (a, b) => imageTyping(a, b, model),
  );
  return (
    <div data-inspector-field="params" onBlur={draft.flushOnLeave}>
      <ImageParams scope="canvas" variant="compact" model={model} value={draft.shown} onChange={draft.change} />
    </div>
  );
}

export function VideoParamsEditor({ nodeId, data, model }: Props<GenVideoData>) {
  const store = useCanvasDocStore();
  // 「多镜头」面板展开与否只是界面状态（节点里只存是否启用与分镜）
  const [showShots, setShowShots] = useState(false);
  const bound = videoHasBoundVideo(data);
  const value = useMemo(() => videoValueOf(model, data.params, bound, showShots), [model, data.params, bound, showShots]);
  const draft = useParamsDraft(
    value,
    (next) => {
      const ops = paramsDiffOps(nodeId, data.params, { ...data.params, ...videoParamsOf(model, next) });
      if (ops.length > 0) store.getState().commit(ops, { label: LABEL });
    },
    videoTyping,
  );
  // 有没存的分镜文字时也按当前的展开状态显示（草稿里记的是打字那一刻的）
  const multiShot = draft.shown.multiShot;
  const shown = { ...draft.shown, multiShot: { ...multiShot, show: showShots || multiShot.enabled } };
  return (
    <div data-inspector-field="params" onBlur={draft.flushOnLeave}>
      <VideoParams
        scope="canvas"
        variant="compact"
        model={model}
        value={shown}
        onChange={(next) => {
          setShowShots(next.multiShot.show);
          // 只是展开 / 收起多镜头面板：界面状态，不写文档、不记撤销
          if (onlyPanelToggled(shown, next)) return;
          draft.change(next);
        }}
      />
    </div>
  );
}

export function VoiceParamsEditor({ nodeId, data, model }: Props<GenVoiceData>) {
  const store = useCanvasDocStore();
  const value = useMemo(() => voiceValueOf(model, data), [model, data]);
  const draft = useParamsDraft(
    value,
    (next) => {
      const ops = voiceDataOps(nodeId, data, voiceDataOf(model, next));
      if (ops.length > 0) store.getState().commit(ops, { label: LABEL });
    },
    voiceTyping,
  );
  return (
    <div data-inspector-field="params" onBlur={draft.flushOnLeave}>
      <VoiceParams scope="canvas" variant="compact" model={model} value={draft.shown} onChange={draft.change} />
    </div>
  );
}
